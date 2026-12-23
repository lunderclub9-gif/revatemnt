import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import express from 'express';

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'revetement-business-'));
process.env.REVETEMENT_DATA_DIR = tempRoot;
delete process.env.REVETEMENT_OWNER_PASSCODE;

const dbMod = await import('../db');
const authMod = await import('../auth');
const secMod = await import('../security');
const { authRouter } = await import('../routes/auth');
const { coreRouter } = await import('../routes/core');
const { operationsRouter } = await import('../routes/operations');

let server: http.Server;
let baseUrl = '';

async function apiJson(
  method: string,
  route: string,
  body?: unknown,
  token?: string,
  extraHeaders?: Record<string, string>
): Promise<{ status: number; data: Record<string, unknown> }> {
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(extraHeaders || {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    data = { raw: text };
  }
  return { status: res.status, data };
}

before(async () => {
  dbMod.getDb();

  const app = express();
  app.use(secMod.createCorsMiddleware());
  app.use(express.json({ limit: '15mb' }));
  app.use(authMod.attachAuth);
  app.use('/api/auth', authRouter);
  app.use('/api', coreRouter);
  app.use('/api', operationsRouter);

  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  dbMod.closeAndResetDbForRestore();
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

describe('Business transformation: quote conversion, payment guards, profitability, and dashboard date filters', () => {
  let ownerToken = '';
  let androidToken = '';
  let customerId = '';
  let accountId = '';
  let quoteForInvoiceId = '';
  let quoteForProjectId = '';
  let convertedInvoiceId = '';
  let convertedProjectId = '';
  let productId = '';

  it('sets up Owner, Android field session, customer, bank account, and stock product', async () => {
    const setup = await apiJson('POST', '/api/auth/setup', {
      fullName: 'Direction Générale',
      email: 'dir@revetement.test',
      password: 'StrongPassword123!',
      deviceName: 'Poste Windows ERP',
      platform: 'WINDOWS_ERP',
    });
    assert.equal(setup.status, 200);
    ownerToken = setup.data.token as string;

    const androidLogin = await apiJson('POST', '/api/auth/login', {
      email: 'dir@revetement.test',
      password: 'StrongPassword123!',
      deviceName: 'Android Terrain',
      platform: 'ANDROID_COMPANION',
    });
    assert.equal(androidLogin.status, 200);
    androidToken = androidLogin.data.token as string;

    const cust = await apiJson(
      'POST',
      '/api/partners',
      {
        kind: 'CUSTOMER',
        name: 'SARL Industrie Nord',
        contactName: 'Karim Benali',
        email: 'contact@industrienord.test',
        phone: '+213550112233',
        address: 'Zone Industrielle Rouiba',
      },
      ownerToken
    );
    assert.equal(cust.status, 201);
    customerId = cust.data.id as string;

    const acc = await apiJson(
      'POST',
      '/api/finance/accounts',
      { name: 'CPA Principal', kind: 'BANK', iban: '00400123456', currency: 'DZD', balanceMinor: 0 },
      ownerToken
    );
    assert.equal(acc.status, 201);
    accountId = acc.data.id as string;

    const prod = await apiJson(
      'POST',
      '/api/stock/products',
      {
        sku: 'EPX-200',
        name: 'Résine Époxy Autolissante',
        category: 'Époxy',
        unit: 'kg',
        availableQty: 500,
        reservedQty: 0,
        minQty: 50,
        unitCostMinor: 120000, // 1 200.00 DA / kg
        consumptionPerM2: 0.5,
        coatsDefault: 2,
      },
      ownerToken
    );
    assert.equal(prod.status, 201);
    productId = prod.data.id as string;
  });

  it('rejects concurrent invoice number collisions with atomic sequential numbering', async () => {
    const payload = {
      type: 'INVOICE',
      customerId,
      issueDate: '2026-12-10',
      dueDate: '2027-01-10',
      lines: [{ description: 'Préparation sablage', quantity: 10, unit: 'm²', unitPriceMinor: 100000, tvaRateBps: 1900 }],
    };
    const results = await Promise.all([
      apiJson('POST', '/api/finance/invoices', payload, ownerToken),
      apiJson('POST', '/api/finance/invoices', payload, ownerToken),
      apiJson('POST', '/api/finance/invoices', payload, ownerToken),
    ]);
    assert.ok(results.every((r) => r.status === 201));
    const numbers = new Set(results.map((r) => r.data.number as string));
    assert.equal(numbers.size, 3);
  });

  it('converts quotes to invoices and projects atomically, prevents double conversion, and blocks payments on quotes/cancelled', async () => {
    const q1 = await apiJson(
      'POST',
      '/api/finance/invoices',
      {
        type: 'QUOTE',
        customerId,
        issueDate: '2026-12-15',
        dueDate: '2027-01-15',
        lines: [
          { description: 'Revêtement époxy atelier', quantity: 100, unit: 'm²', unitPriceMinor: 250000, tvaRateBps: 1900 },
        ],
      },
      ownerToken
    );
    assert.equal(q1.status, 201);
    quoteForInvoiceId = q1.data.id as string;

    // Recording a payment directly on a QUOTE must be rejected (400).
    const payQuote = await apiJson(
      'POST',
      '/api/finance/payments',
      {
        invoiceId: quoteForInvoiceId,
        amountMinor: 100000,
        paymentDate: '2026-12-16',
        method: 'BANK_TRANSFER',
        accountId,
      },
      ownerToken
    );
    assert.equal(payQuote.status, 400);

    // Convert quote -> invoice, preserving exact integer centimes (HT 25 000 000, TTC 29 750 000).
    const convInv = await apiJson('POST', `/api/finance/invoices/${quoteForInvoiceId}/convert`, { target: 'INVOICE' }, ownerToken);
    assert.equal(convInv.status, 201);
    assert.equal(convInv.data.totalHtMinor, 25000000);
    assert.equal(convInv.data.totalTtcMinor, 29750000);
    convertedInvoiceId = convInv.data.id as string;

    // Double conversion must fail with 409.
    const dupConv = await apiJson('POST', `/api/finance/invoices/${quoteForInvoiceId}/convert`, { target: 'INVOICE' }, ownerToken);
    assert.equal(dupConv.status, 409);

    // Payment on a CANCELLED invoice must be rejected (400).
    const db = dbMod.getDb();
    db.prepare("UPDATE invoices SET status = 'CANCELLED' WHERE id = ?").run(convertedInvoiceId);
    const payCancelled = await apiJson(
      'POST',
      '/api/finance/payments',
      {
        invoiceId: convertedInvoiceId,
        amountMinor: 100000,
        paymentDate: '2026-12-16',
        method: 'BANK_TRANSFER',
        accountId,
      },
      ownerToken
    );
    assert.equal(payCancelled.status, 400);

    // Convert a second quote -> project and verify Android sees it immediately via shared SQLite.
    const q2 = await apiJson(
      'POST',
      '/api/finance/invoices',
      {
        type: 'QUOTE',
        customerId,
        issueDate: '2026-12-16',
        dueDate: '2027-01-16',
        lines: [
          { description: 'Peinture industrielle hangar', quantity: 50, unit: 'm²', unitPriceMinor: 300000, tvaRateBps: 1900 },
        ],
      },
      ownerToken
    );
    assert.equal(q2.status, 201);
    quoteForProjectId = q2.data.id as string;

    const convPrj = await apiJson('POST', `/api/finance/invoices/${quoteForProjectId}/convert`, { target: 'PROJECT' }, ownerToken);
    assert.equal(convPrj.status, 201);
    convertedProjectId = convPrj.data.id as string;

    const androidProjects = await apiJson('GET', '/api/projects', undefined, androidToken);
    assert.equal(androidProjects.status, 200);
    const list = androidProjects.data as unknown as Array<Record<string, unknown>>;
    assert.ok(list.some((p) => p.id === convertedProjectId));
  });

  it('computes real project profitability from linked invoices, stock OUT movements, expenses, and work logs', async () => {
    const db = dbMod.getDb();
    // Set project budget lower than combined costs to verify isOverBudget & isLossMaking flags.
    db.prepare('UPDATE projects SET budget_minor = 10000000 WHERE id = ?').run(convertedProjectId);

    // Link a confirmed invoice: HT 15 000 000, TTC 17 850 000
    const inv = await apiJson(
      'POST',
      '/api/finance/invoices',
      {
        type: 'INVOICE',
        customerId,
        projectId: convertedProjectId,
        issueDate: '2026-12-18',
        dueDate: '2027-01-18',
        lines: [{ description: 'Travaux confirmés', quantity: 50, unit: 'm²', unitPriceMinor: 300000, tvaRateBps: 1900 }],
      },
      ownerToken
    );
    assert.equal(inv.status, 201);

    // Partial payment: 5 000 000 centimes
    const pay = await apiJson(
      'POST',
      '/api/finance/payments',
      {
        invoiceId: inv.data.id,
        amountMinor: 5000000,
        paymentDate: '2026-12-19',
        method: 'BANK_TRANSFER',
        accountId,
      },
      ownerToken
    );
    assert.equal(pay.status, 201);

    // Stock OUT: 100 kg × 120 000 centimes = 12 000 000 centimes material cost
    const mov = await apiJson(
      'POST',
      '/api/stock/movements',
      { productId, kind: 'OUT', quantity: 100, projectId: convertedProjectId, reason: 'Application zone principale' },
      ownerToken
    );
    assert.equal(mov.status, 201);

    // Expense: HT 4 000 000 centimes -> total cost = 16 000 000 > budget (10 000 000) & > revenue HT (15 000 000)
    const exp = await apiJson(
      'POST',
      '/api/finance/expenses',
      {
        category: 'Transport',
        description: 'Livraison chantier hangar',
        projectId: convertedProjectId,
        amountHtMinor: 4000000,
        tvaRateBps: 1900,
        expenseDate: '2026-12-20',
      },
      ownerToken
    );
    assert.equal(exp.status, 201);

    // Work log: 12.5 hours
    const wl = await apiJson(
      'POST',
      `/api/projects/${convertedProjectId}/work-logs`,
      { summary: 'Ponçage et primaire', hoursWorked: 12.5, logDate: '2026-12-20' },
      androidToken
    );
    assert.equal(wl.status, 201);

    const prof = await apiJson('GET', `/api/projects/${convertedProjectId}/profitability`, undefined, ownerToken);
    assert.equal(prof.status, 200);
    assert.equal(prof.data.hasConfirmedRevenue, true);
    assert.equal(prof.data.invoicedHtMinor, 15000000);
    assert.equal(prof.data.collectedTtcMinor, 5000000);
    assert.equal(prof.data.materialsCostMinor, 12000000);
    assert.equal(prof.data.expensesHtMinor, 4000000);
    assert.equal(prof.data.effectiveCostMinor, 16000000);
    assert.equal(prof.data.marginMinor, -1000000);
    assert.equal(prof.data.laborHours, 12.5);
    assert.equal(prof.data.isOverBudget, true);
    assert.equal(prof.data.isLossMaking, true);
  });

  it('filters dashboard KPIs by ISO date range and rejects malformed dates', async () => {
    const bad = await apiJson('GET', '/api/dashboard?from=not-a-date', undefined, ownerToken);
    assert.equal(bad.status, 400);

    const decLate = await apiJson('GET', '/api/dashboard?from=2026-12-18&to=2026-12-21', undefined, ownerToken);
    assert.equal(decLate.status, 200);
    const kpisLate = decLate.data.kpis as Record<string, number>;
    assert.equal(kpisLate.revenueMinor, 17850000); // only the 2026-12-18 invoice
    assert.equal(kpisLate.paymentsReceivedMinor, 5000000); // only the 2026-12-19 payment
    assert.equal(kpisLate.expensesMinor, 4760000); // 4 000 000 HT + 19% TVA
    assert.equal(kpisLate.netProfitMinor, 17850000 - 4760000);

    const emptyPeriod = await apiJson('GET', '/api/dashboard?from=2025-01-01&to=2025-01-31', undefined, ownerToken);
    assert.equal(emptyPeriod.status, 200);
    const kpisEmpty = emptyPeriod.data.kpis as Record<string, number>;
    assert.equal(kpisEmpty.revenueMinor, 0);
    assert.equal(kpisEmpty.paymentsReceivedMinor, 0);
    assert.equal(kpisEmpty.expensesMinor, 0);
    assert.equal(kpisEmpty.netProfitMinor, 0);
  });
});

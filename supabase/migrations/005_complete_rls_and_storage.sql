-- REVÊTEMENT v1.2 — Complete RLS Policies & Private Storage Hardening (Migration 005)
-- Enforces strict tenant isolation and RBAC directly at the PostgreSQL layer.

-- Enable RLS on all new tables added in migration 004
ALTER TABLE public.project_phases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.work_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inspections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calendar_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.maintenance_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contracts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.backup_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sync_operations ENABLE ROW LEVEL SECURITY;

-- Base tenant tables missing policies in 002
DROP POLICY IF EXISTS "companies_read_own" ON public.companies;
CREATE POLICY "companies_read_own" ON public.companies
  FOR SELECT USING (id = public.current_company_id());

DROP POLICY IF EXISTS "companies_admin_update" ON public.companies;
CREATE POLICY "companies_admin_update" ON public.companies
  FOR UPDATE USING (id = public.current_company_id() AND public.current_role() IN ('OWNER','ADMIN'))
  WITH CHECK (id = public.current_company_id() AND public.current_role() IN ('OWNER','ADMIN'));

DROP POLICY IF EXISTS "profiles_read_tenant" ON public.profiles;
CREATE POLICY "profiles_read_tenant" ON public.profiles
  FOR SELECT USING (company_id = public.current_company_id());

DROP POLICY IF EXISTS "profiles_admin_manage" ON public.profiles;
CREATE POLICY "profiles_admin_manage" ON public.profiles
  FOR ALL USING (company_id = public.current_company_id() AND public.current_role() IN ('OWNER','ADMIN'))
  WITH CHECK (company_id = public.current_company_id() AND public.current_role() IN ('OWNER','ADMIN'));

DROP POLICY IF EXISTS "activities_tenant_read" ON public.activities;
CREATE POLICY "activities_tenant_read" ON public.activities
  FOR SELECT USING (company_id = public.current_company_id());

DROP POLICY IF EXISTS "activities_admin_write" ON public.activities;
CREATE POLICY "activities_admin_write" ON public.activities
  FOR ALL USING (company_id = public.current_company_id() AND public.current_role() IN ('OWNER','ADMIN','MANAGER'))
  WITH CHECK (company_id = public.current_company_id() AND public.current_role() IN ('OWNER','ADMIN','MANAGER'));

DROP POLICY IF EXISTS "partners_tenant_read" ON public.partners;
CREATE POLICY "partners_tenant_read" ON public.partners
  FOR SELECT USING (company_id = public.current_company_id());

DROP POLICY IF EXISTS "partners_write_ops" ON public.partners;
CREATE POLICY "partners_write_ops" ON public.partners
  FOR ALL USING (company_id = public.current_company_id() AND public.current_role() IN ('OWNER','ADMIN','MANAGER','ACCOUNTANT'))
  WITH CHECK (company_id = public.current_company_id() AND public.current_role() IN ('OWNER','ADMIN','MANAGER','ACCOUNTANT'));

DROP POLICY IF EXISTS "project_activities_read" ON public.project_activities;
CREATE POLICY "project_activities_read" ON public.project_activities
  FOR SELECT USING (EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.company_id = public.current_company_id()));

DROP POLICY IF EXISTS "invoice_lines_finance" ON public.invoice_lines;
CREATE POLICY "invoice_lines_finance" ON public.invoice_lines
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.invoices i
      WHERE i.id = invoice_id AND i.company_id = public.current_company_id()
    ) AND public.current_role() IN ('OWNER','ADMIN','MANAGER','ACCOUNTANT')
  );

DROP POLICY IF EXISTS "payments_finance" ON public.payments;
CREATE POLICY "payments_finance" ON public.payments
  FOR ALL USING (company_id = public.current_company_id() AND public.current_role() IN ('OWNER','ADMIN','MANAGER','ACCOUNTANT'))
  WITH CHECK (company_id = public.current_company_id() AND public.current_role() IN ('OWNER','ADMIN','MANAGER','ACCOUNTANT'));

-- Project execution
CREATE POLICY "project_phases_read" ON public.project_phases FOR SELECT USING (company_id = public.current_company_id());
CREATE POLICY "project_phases_write" ON public.project_phases FOR ALL
  USING (company_id = public.current_company_id() AND public.current_role() IN ('OWNER','ADMIN','MANAGER','SUPERVISOR'))
  WITH CHECK (company_id = public.current_company_id() AND public.current_role() IN ('OWNER','ADMIN','MANAGER','SUPERVISOR'));

CREATE POLICY "work_logs_read" ON public.work_logs FOR SELECT USING (company_id = public.current_company_id());
CREATE POLICY "work_logs_insert" ON public.work_logs FOR INSERT WITH CHECK (company_id = public.current_company_id());

CREATE POLICY "inspections_read" ON public.inspections FOR SELECT USING (company_id = public.current_company_id());
CREATE POLICY "inspections_write" ON public.inspections FOR ALL
  USING (company_id = public.current_company_id() AND public.current_role() IN ('OWNER','ADMIN','MANAGER','SUPERVISOR'))
  WITH CHECK (company_id = public.current_company_id() AND public.current_role() IN ('OWNER','ADMIN','MANAGER','SUPERVISOR'));

-- Finance extensions (strictly hidden from EMPLOYEE / SUPERVISOR)
CREATE POLICY "bank_accounts_finance" ON public.bank_accounts FOR ALL
  USING (company_id = public.current_company_id() AND public.current_role() IN ('OWNER','ADMIN','ACCOUNTANT'))
  WITH CHECK (company_id = public.current_company_id() AND public.current_role() IN ('OWNER','ADMIN','ACCOUNTANT'));

CREATE POLICY "expenses_finance" ON public.expenses FOR ALL
  USING (company_id = public.current_company_id() AND public.current_role() IN ('OWNER','ADMIN','MANAGER','ACCOUNTANT'))
  WITH CHECK (company_id = public.current_company_id() AND public.current_role() IN ('OWNER','ADMIN','MANAGER','ACCOUNTANT'));

-- Stock & procurement
CREATE POLICY "stock_products_read" ON public.stock_products FOR SELECT USING (company_id = public.current_company_id());
CREATE POLICY "stock_products_write" ON public.stock_products FOR ALL
  USING (company_id = public.current_company_id() AND public.current_role() IN ('OWNER','ADMIN','MANAGER','SUPERVISOR'))
  WITH CHECK (company_id = public.current_company_id() AND public.current_role() IN ('OWNER','ADMIN','MANAGER','SUPERVISOR'));

CREATE POLICY "stock_movements_read" ON public.stock_movements FOR SELECT USING (company_id = public.current_company_id());
CREATE POLICY "stock_movements_insert" ON public.stock_movements FOR INSERT WITH CHECK (company_id = public.current_company_id());

CREATE POLICY "po_read_write" ON public.purchase_orders FOR ALL
  USING (company_id = public.current_company_id() AND public.current_role() IN ('OWNER','ADMIN','MANAGER','ACCOUNTANT'))
  WITH CHECK (company_id = public.current_company_id() AND public.current_role() IN ('OWNER','ADMIN','MANAGER','ACCOUNTANT'));

-- Tasks, comments, calendar
DROP POLICY IF EXISTS "tasks_read" ON public.tasks;
CREATE POLICY "tasks_read" ON public.tasks FOR SELECT USING (company_id = public.current_company_id());
DROP POLICY IF EXISTS "tasks_write" ON public.tasks;
CREATE POLICY "tasks_write" ON public.tasks FOR ALL
  USING (company_id = public.current_company_id() AND (public.current_role() IN ('OWNER','ADMIN','MANAGER','SUPERVISOR') OR assignee_id = auth.uid()))
  WITH CHECK (company_id = public.current_company_id());

CREATE POLICY "task_comments_rw" ON public.task_comments FOR ALL
  USING (company_id = public.current_company_id())
  WITH CHECK (company_id = public.current_company_id());

CREATE POLICY "calendar_events_rw" ON public.calendar_events FOR ALL
  USING (company_id = public.current_company_id())
  WITH CHECK (company_id = public.current_company_id());

-- Notes write policies
DROP POLICY IF EXISTS "notes_write_own" ON public.notes;
CREATE POLICY "notes_write_own" ON public.notes FOR ALL
  USING (company_id = public.current_company_id() AND (author_id = auth.uid() OR public.current_role() IN ('OWNER','ADMIN')))
  WITH CHECK (company_id = public.current_company_id() AND author_id = auth.uid());

-- HR (restricted from EMPLOYEE)
CREATE POLICY "employees_hr_access" ON public.employees FOR ALL
  USING (company_id = public.current_company_id() AND public.current_role() IN ('OWNER','ADMIN','MANAGER','ACCOUNTANT'))
  WITH CHECK (company_id = public.current_company_id() AND public.current_role() IN ('OWNER','ADMIN','MANAGER'));

CREATE POLICY "leaves_hr_access" ON public.leave_requests FOR ALL
  USING (company_id = public.current_company_id() AND public.current_role() IN ('OWNER','ADMIN','MANAGER','SUPERVISOR'))
  WITH CHECK (company_id = public.current_company_id() AND public.current_role() IN ('OWNER','ADMIN','MANAGER','SUPERVISOR'));

-- Assets & Maintenance
CREATE POLICY "assets_read" ON public.assets FOR SELECT USING (company_id = public.current_company_id());
CREATE POLICY "assets_write" ON public.assets FOR ALL
  USING (company_id = public.current_company_id() AND public.current_role() IN ('OWNER','ADMIN','MANAGER','SUPERVISOR'))
  WITH CHECK (company_id = public.current_company_id() AND public.current_role() IN ('OWNER','ADMIN','MANAGER','SUPERVISOR'));

CREATE POLICY "maintenance_read" ON public.maintenance_records FOR SELECT USING (company_id = public.current_company_id());
CREATE POLICY "maintenance_write" ON public.maintenance_records FOR ALL
  USING (company_id = public.current_company_id() AND public.current_role() IN ('OWNER','ADMIN','MANAGER','SUPERVISOR'))
  WITH CHECK (company_id = public.current_company_id() AND public.current_role() IN ('OWNER','ADMIN','MANAGER','SUPERVISOR'));

-- Contracts
CREATE POLICY "contracts_read" ON public.contracts FOR SELECT
  USING (company_id = public.current_company_id() AND public.current_role() IN ('OWNER','ADMIN','MANAGER','ACCOUNTANT'));
CREATE POLICY "contracts_write" ON public.contracts FOR ALL
  USING (company_id = public.current_company_id() AND public.current_role() IN ('OWNER','ADMIN','MANAGER'))
  WITH CHECK (company_id = public.current_company_id() AND public.current_role() IN ('OWNER','ADMIN','MANAGER'));

-- Documents with confidentiality tiers (RESTRICTED_HR strictly limited to OWNER/ADMIN/MANAGER)
CREATE POLICY "documents_read_scoped" ON public.documents FOR SELECT USING (
  company_id = public.current_company_id()
  AND (
    access_level = 'COMPANY'
    OR (access_level = 'MANAGEMENT' AND public.current_role() <> 'EMPLOYEE')
    OR (access_level = 'RESTRICTED_HR' AND public.current_role() IN ('OWNER','ADMIN','MANAGER'))
  )
);
CREATE POLICY "documents_write_scoped" ON public.documents FOR ALL
  USING (
    company_id = public.current_company_id()
    AND (access_level <> 'RESTRICTED_HR' OR public.current_role() IN ('OWNER','ADMIN','MANAGER'))
    AND public.current_role() IN ('OWNER','ADMIN','MANAGER','SUPERVISOR','ACCOUNTANT')
  )
  WITH CHECK (
    company_id = public.current_company_id()
    AND (access_level <> 'RESTRICTED_HR' OR public.current_role() IN ('OWNER','ADMIN','MANAGER'))
  );

CREATE POLICY "document_versions_read" ON public.document_versions FOR SELECT USING (
  company_id = public.current_company_id()
  AND EXISTS (
    SELECT 1 FROM public.documents d
    WHERE d.id = document_id
      AND d.company_id = public.current_company_id()
      AND (
        d.access_level = 'COMPANY'
        OR (d.access_level = 'MANAGEMENT' AND public.current_role() <> 'EMPLOYEE')
        OR (d.access_level = 'RESTRICTED_HR' AND public.current_role() IN ('OWNER','ADMIN','MANAGER'))
      )
  )
);

-- Notifications & rules
CREATE POLICY "notifications_read_role" ON public.notifications FOR SELECT USING (
  company_id = public.current_company_id()
  AND (recipient_role = 'ALL' OR recipient_role = public.current_role() OR public.current_role() IN ('OWNER','ADMIN'))
);
CREATE POLICY "notifications_update_role" ON public.notifications FOR UPDATE USING (
  company_id = public.current_company_id()
  AND (recipient_role = 'ALL' OR recipient_role = public.current_role() OR public.current_role() IN ('OWNER','ADMIN'))
);
CREATE POLICY "notification_rules_read" ON public.notification_rules FOR SELECT USING (company_id = public.current_company_id());
CREATE POLICY "notification_rules_manage" ON public.notification_rules FOR ALL
  USING (company_id = public.current_company_id() AND public.current_role() IN ('OWNER','ADMIN'))
  WITH CHECK (company_id = public.current_company_id() AND public.current_role() IN ('OWNER','ADMIN'));

-- User preferences & sync & backups
CREATE POLICY "user_prefs_own" ON public.user_preferences FOR ALL
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

CREATE POLICY "sync_ops_own" ON public.sync_operations FOR ALL
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

CREATE POLICY "backups_admin_only" ON public.backup_records FOR ALL
  USING (company_id = public.current_company_id() AND public.current_role() IN ('OWNER','ADMIN'))
  WITH CHECK (company_id = public.current_company_id() AND public.current_role() IN ('OWNER','ADMIN'));

-- Audit append-only policy
DROP POLICY IF EXISTS "audit_insert_auth" ON public.audit_events;
CREATE POLICY "audit_insert_auth" ON public.audit_events
  FOR INSERT WITH CHECK (company_id = public.current_company_id());

-- Harden private storage bucket policies (replace overly broad 003 policy)
-- Storage path format: <company_id>/<access_level>/<document_id>/<filename>
DROP POLICY IF EXISTS "docs_authenticated_read" ON storage.objects;
DROP POLICY IF EXISTS "docs_tenant_read" ON storage.objects;
DROP POLICY IF EXISTS "docs_tenant_write" ON storage.objects;
DROP POLICY IF EXISTS "docs_tenant_delete" ON storage.objects;

CREATE POLICY "docs_tenant_read" ON storage.objects FOR SELECT USING (
  bucket_id = 'revetement-documents'
  AND (storage.foldername(name))[1] = public.current_company_id()::text
  AND (
    (storage.foldername(name))[2] = 'COMPANY'
    OR ((storage.foldername(name))[2] = 'MANAGEMENT' AND public.current_role() <> 'EMPLOYEE')
    OR ((storage.foldername(name))[2] = 'RESTRICTED_HR' AND public.current_role() IN ('OWNER','ADMIN','MANAGER'))
  )
);

CREATE POLICY "docs_tenant_write" ON storage.objects FOR INSERT WITH CHECK (
  bucket_id = 'revetement-documents'
  AND (storage.foldername(name))[1] = public.current_company_id()::text
  AND public.current_role() IN ('OWNER','ADMIN','MANAGER','SUPERVISOR','ACCOUNTANT')
  AND (
    (storage.foldername(name))[2] <> 'RESTRICTED_HR'
    OR public.current_role() IN ('OWNER','ADMIN','MANAGER')
  )
);

CREATE POLICY "docs_tenant_delete" ON storage.objects FOR DELETE USING (
  bucket_id = 'revetement-documents'
  AND (storage.foldername(name))[1] = public.current_company_id()::text
  AND public.current_role() IN ('OWNER','ADMIN','MANAGER')
);

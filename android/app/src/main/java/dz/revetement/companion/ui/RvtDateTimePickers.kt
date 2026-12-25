package dz.revetement.companion.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.width
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.DatePickerDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TimePicker
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter

private val rvtDateDisplay = DateTimeFormatter.ofPattern("dd/MM/yyyy")

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun RvtDatePickerField(
    value: String,
    onValueChange: (String) -> Unit,
    label: String,
    modifier: Modifier = Modifier
) {
    var open by remember { mutableStateOf(false) }
    val selected = remember(value) {
        runCatching { LocalDate.parse(value.take(10)) }.getOrDefault(LocalDate.now())
    }
    OutlinedTextField(
        value = runCatching { LocalDate.parse(value.take(10)).format(rvtDateDisplay) }
            .getOrDefault(value),
        onValueChange = {},
        readOnly = true,
        label = { Text(label) },
        singleLine = true,
        modifier = modifier.clickable { open = true },
        trailingIcon = { Text("▦", color = RvtAccentText) },
        colors = rvtInputColors()
    )
    if (open) {
        val state = rememberDatePickerState(
            initialSelectedDateMillis = selected.atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli()
        )
        DatePickerDialog(
            onDismissRequest = { open = false },
            confirmButton = {
                TextButton(onClick = {
                    state.selectedDateMillis?.let { millis ->
                        onValueChange(Instant.ofEpochMilli(millis).atZone(ZoneOffset.UTC).toLocalDate().toString())
                    }
                    open = false
                }) { Text("Valider", color = RvtAccentText) }
            },
            dismissButton = {
                Row {
                    TextButton(onClick = { onValueChange(""); open = false }) {
                        Text("Effacer", color = RvtTextSecondary)
                    }
                    TextButton(onClick = {
                        onValueChange(LocalDate.now().toString())
                        open = false
                    }) { Text("Aujourd'hui", color = RvtAccentText) }
                }
            },
            colors = DatePickerDefaults.colors(
                containerColor = RvtPanel,
                titleContentColor = RvtTextPrimary,
                headlineContentColor = RvtTextPrimary,
                weekdayContentColor = RvtTextSecondary,
                subheadContentColor = RvtTextSecondary,
                yearContentColor = RvtTextPrimary,
                currentYearContentColor = RvtAccentText,
                selectedYearContentColor = Color.White,
                selectedYearContainerColor = RvtAccent,
                dayContentColor = RvtTextPrimary,
                disabledDayContentColor = RvtTextSecondary,
                selectedDayContentColor = Color.White,
                disabledSelectedDayContentColor = Color.White,
                selectedDayContainerColor = RvtAccent,
                todayContentColor = RvtAccentText,
                todayDateBorderColor = RvtAccentText
            )
        ) {
            DatePicker(state = state)
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun RvtTimePickerField(
    value: String,
    onValueChange: (String) -> Unit,
    label: String,
    modifier: Modifier = Modifier
) {
    var open by remember { mutableStateOf(false) }
    val hour = value.take(2).toIntOrNull()?.coerceIn(0, 23) ?: 9
    val minute = value.drop(3).take(2).toIntOrNull()?.coerceIn(0, 59) ?: 0
    OutlinedTextField(
        value = value,
        onValueChange = {},
        readOnly = true,
        label = { Text(label) },
        singleLine = true,
        modifier = modifier.clickable { open = true },
        trailingIcon = { Text("◷", color = RvtAccentText) },
        colors = rvtInputColors()
    )
    if (open) {
        val state = rememberTimePickerState(initialHour = hour, initialMinute = minute, is24Hour = true)
        AlertDialog(
            onDismissRequest = { open = false },
            containerColor = RvtPanel,
            title = { Text(label, color = RvtTextPrimary) },
            text = {
                TimePicker(
                    state = state,
                    colors = TimePickerDefaults.colors(
                        clockDialColor = Color(0xFF1A1420),
                        clockDialSelectedContentColor = Color.White,
                        clockDialUnselectedContentColor = RvtTextPrimary,
                        selectorColor = RvtAccent,
                        containerColor = RvtPanel,
                        periodSelectorBorderColor = RvtBorder,
                        periodSelectorSelectedContainerColor = RvtAccent,
                        periodSelectorUnselectedContainerColor = Color(0xFF1A1420),
                        periodSelectorSelectedContentColor = Color.White,
                        periodSelectorUnselectedContentColor = RvtTextPrimary,
                        timeSelectorSelectedContainerColor = RvtAccent,
                        timeSelectorUnselectedContainerColor = Color(0xFF1A1420),
                        timeSelectorSelectedContentColor = Color.White,
                        timeSelectorUnselectedContentColor = RvtTextPrimary
                    )
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    onValueChange("%02d:%02d".format(state.hour, state.minute))
                    open = false
                }) { Text("Valider", color = RvtAccentText) }
            },
            dismissButton = {
                TextButton(onClick = { open = false }) { Text("Annuler", color = RvtTextSecondary) }
            }
        )
    }
}

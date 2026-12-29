import { Calendar } from 'lucide-react';
import { useRef, useState, type ChangeEvent } from 'react';
import {
  formatIsoDatePtBr,
  isValidIsoCalendarDate,
  maskBrDateInput,
  parseBrDateToIso,
} from '../lib/dates';

export interface DateInputBrProps {
  id?: string;
  value: string;
  onChange: (nextIsoDate: string) => void;
  required?: boolean;
  disabled?: boolean;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
}

/**
 * Brazilian-locale date input (`dd/mm/aaaa`) backed by canonical `YYYY-MM-DD`
 * state. Renders `dd/mm/aaaa` identically regardless of OS/browser language,
 * supports progressive numeric masking, and provides a 44×44px native calendar
 * picker button for iOS/Android/Desktop convenience.
 */
export function DateInputBr({
  id,
  value,
  onChange,
  required = false,
  disabled = false,
  placeholder = 'dd/mm/aaaa',
  ariaLabel,
  className = '',
}: DateInputBrProps) {
  const formattedCanonical =
    value && isValidIsoCalendarDate(value) ? formatIsoDatePtBr(value) : '';
  const [draft, setDraft] = useState(formattedCanonical);
  const [prevValue, setPrevValue] = useState(value);
  const [invalidHint, setInvalidHint] = useState(false);

  const pickerRef = useRef<HTMLInputElement | null>(null);

  if (value !== prevValue) {
    setPrevValue(value);
    setDraft(formattedCanonical);
    setInvalidHint(false);
  }

  function handleTextChange(event: ChangeEvent<HTMLInputElement>) {
    const raw = event.target.value;
    if (!raw.trim()) {
      setDraft('');
      setInvalidHint(false);
      onChange('');
      return;
    }

    const masked = maskBrDateInput(raw);
    setDraft(masked);

    const parsed = parseBrDateToIso(masked);
    if (parsed) {
      setInvalidHint(false);
      onChange(parsed);
    } else if (masked.length === 10) {
      setInvalidHint(true);
    } else {
      setInvalidHint(false);
    }
  }

  function handleBlur() {
    if (!draft.trim()) {
      setInvalidHint(false);
      if (value !== '') {
        onChange('');
      }
      return;
    }
    const parsed = parseBrDateToIso(draft);
    if (parsed) {
      setDraft(formatIsoDatePtBr(parsed));
      setInvalidHint(false);
      if (parsed !== value) {
        onChange(parsed);
      }
      return;
    }
    setInvalidHint(true);
  }

  function handlePickerChange(event: ChangeEvent<HTMLInputElement>) {
    const nextIso = event.target.value;
    if (!nextIso) {
      setDraft('');
      setInvalidHint(false);
      onChange('');
      return;
    }
    if (isValidIsoCalendarDate(nextIso)) {
      setDraft(formatIsoDatePtBr(nextIso));
      setInvalidHint(false);
      onChange(nextIso);
    }
  }

  function handleOpenPicker() {
    const picker = pickerRef.current;
    if (!picker || disabled) {
      return;
    }
    if (typeof picker.showPicker === 'function') {
      try {
        picker.showPicker();
      } catch {
        // Fallback: native transparent input click handles Safari/iOS.
      }
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="relative flex items-center">
        <input
          id={id}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          maxLength={10}
          required={required}
          disabled={disabled}
          aria-label={ariaLabel}
          aria-invalid={invalidHint || undefined}
          placeholder={placeholder}
          value={draft}
          onChange={handleTextChange}
          onBlur={handleBlur}
          className={`nos-input tabular-nums-nos w-full pr-12 ${className}`.trim()}
        />

        <div className="absolute right-0.5 flex h-11 w-11 items-center justify-center rounded-[10px] text-[var(--nos-ink-secondary)] hover:bg-[var(--nos-elevated)] hover:text-[var(--nos-ink-primary)]">
          <Calendar size={17} strokeWidth={1.75} aria-hidden="true" />
          <input
            ref={pickerRef}
            type="date"
            tabIndex={-1}
            aria-hidden="true"
            disabled={disabled}
            value={isValidIsoCalendarDate(value) ? value : ''}
            onChange={handlePickerChange}
            onClick={handleOpenPicker}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
          />
        </div>
      </div>

      {invalidHint ? (
        <span
          role="alert"
          className="text-[12px] text-[var(--nos-ink-secondary)]"
        >
          Use uma data válida no formato dd/mm/aaaa.
        </span>
      ) : null}
    </div>
  );
}

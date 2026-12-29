import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  formatIsoDatePtBr,
  maskBrDateInput,
  parseBrDateToIso,
} from '../lib/dates';
import { DateInputBr } from './DateInputBr';

describe('Brazilian date helpers & DateInputBr', () => {
  it('formats, masks, and validates real Brazilian dates (dd/mm/yyyy)', () => {
    expect(formatIsoDatePtBr('2026-06-12')).toBe('12/06/2026');
    expect(maskBrDateInput('12062026')).toBe('12/06/2026');
    expect(maskBrDateInput('2026-06-12')).toBe('12/06/2026');
    expect(parseBrDateToIso('12/06/2026')).toBe('2026-06-12');
    expect(parseBrDateToIso('29/02/2024')).toBe('2024-02-29');
    expect(parseBrDateToIso('29/02/2026')).toBeNull();
    expect(parseBrDateToIso('31/04/2026')).toBeNull();
  });

  it('displays dd/mm/yyyy, accepts progressive digits or ISO paste, and shows invalid hint on blur', () => {
    const onChange = vi.fn();
    render(
      <div>
        <label htmlFor="demo-date">Data</label>
        <DateInputBr id="demo-date" value="2026-06-12" onChange={onChange} />
      </div>,
    );

    const input = screen.getByLabelText('Data') as HTMLInputElement;
    expect(input.value).toBe('12/06/2026');

    fireEvent.change(input, { target: { value: '25122026' } });
    expect(input.value).toBe('25/12/2026');
    expect(onChange).toHaveBeenCalledWith('2026-12-25');

    fireEvent.change(input, { target: { value: '2026-07-04' } });
    expect(input.value).toBe('04/07/2026');
    expect(onChange).toHaveBeenCalledWith('2026-07-04');

    fireEvent.change(input, { target: { value: '31/02/2026' } });
    fireEvent.blur(input);
    expect(screen.getByRole('alert')).toHaveTextContent('dd/mm/aaaa');
  });
});

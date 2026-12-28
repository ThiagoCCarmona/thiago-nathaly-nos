import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { PhotoLightbox, type LightboxPhoto } from './PhotoLightbox';

const samplePhotos: LightboxPhoto[] = [
  { id: 'p-1', url: '/api/media/p-1', alt: 'Primeira foto' },
  { id: 'p-2', url: '/api/media/p-2', alt: 'Segunda foto' },
];

function LightboxHarness() {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        Abrir galeria
      </button>
      {open ? (
        <PhotoLightbox
          photos={samplePhotos}
          initialIndex={0}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </div>
  );
}

describe('PhotoLightbox', () => {
  it('dismisses on backdrop click across viewport space without dismissing on image click', async () => {
    const onClose = vi.fn();
    const user = userEvent.setup();

    render(
      <PhotoLightbox
        photos={samplePhotos}
        initialIndex={0}
        onClose={onClose}
      />,
    );

    const img = screen.getByRole('img', { name: 'Primeira foto' });
    await user.click(img);
    expect(onClose).not.toHaveBeenCalled();

    // Click empty flex wrapper around the image (previously swallowed by stopPropagation)
    const stage = img.parentElement as HTMLElement;
    await user.click(stage);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('focuses close button on mount, traps Tab/Shift+Tab, locks body scroll, and restores focus on close', async () => {
    const user = userEvent.setup();
    render(<LightboxHarness />);

    const trigger = screen.getByRole('button', { name: 'Abrir galeria' });
    trigger.focus();
    await user.click(trigger);

    const closeBtn = screen.getByRole('button', { name: 'Fechar foto' });
    const prevBtn = screen.getByRole('button', { name: 'Foto anterior' });
    const nextBtn = screen.getByRole('button', { name: 'Próxima foto' });

    expect(closeBtn).toHaveFocus();
    expect(document.body.style.overflow).toBe('hidden');

    // Shift+Tab from first focusable wraps to last
    await user.tab({ shift: true });
    expect(nextBtn).toHaveFocus();

    // Tab from last focusable wraps back to first
    await user.tab();
    expect(closeBtn).toHaveFocus();

    await user.tab();
    expect(prevBtn).toHaveFocus();

    // Navigate with ArrowRight and close with Escape
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('img', { name: 'Segunda foto' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.body.style.overflow).toBe('');
    expect(trigger).toHaveFocus();
  });
});

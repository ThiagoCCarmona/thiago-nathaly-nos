import type { AvatarFrameDto } from '@nos/shared';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FramedAvatar } from './FramedAvatar';

const gradientFrame: AvatarFrameDto = {
  id: '00000000-0000-4000-a000-000000000003',
  name: 'Aurora Nós',
  isPreset: true,
  config: {
    borderStyle: 'gradient',
    primaryColor: '#FF4D94',
    secondaryColor: '#38BDF8',
    thickness: 4,
    badgeText: 'NÓS',
    badgeBgColor: '#FF4D94',
    badgeTextColor: '#050507',
  },
  overlayMediaId: null,
  overlayUrl: null,
  createdAt: '2026-12-28T12:00:00.000Z',
};

const overlayFrame: AvatarFrameDto = {
  id: '11111111-1111-4000-a000-000000000009',
  name: 'Moldura Estrela',
  isPreset: false,
  config: {
    borderStyle: 'solid',
    primaryColor: '#34D399',
    thickness: 3,
  },
  overlayMediaId: 'media-frame-1',
  overlayUrl: '/api/media/media-frame-1',
  createdAt: '2026-12-28T12:00:00.000Z',
};

describe('FramedAvatar', () => {
  it('renders avatar photo with gradient ring and corner badge', () => {
    const { container } = render(
      <FramedAvatar
        displayName="Nathaly"
        avatarUrl="/api/media/avatar-nathaly"
        frame={gradientFrame}
        size={56}
      />,
    );

    const avatarImg = screen.getByRole('img', { name: 'Avatar de Nathaly' });
    expect(avatarImg).toHaveAttribute('src', '/api/media/avatar-nathaly');

    const root = container.firstElementChild as HTMLElement;
    expect(root).toHaveAttribute('data-frame-style', 'gradient');

    const badge = screen.getByText('NÓS');
    expect(badge).toBeInTheDocument();
    expect(badge).toHaveStyle({
      backgroundColor: '#FF4D94',
      color: '#050507',
    });
  });

  it('renders PNG overlay image when frame.overlayUrl is present', () => {
    render(
      <FramedAvatar
        displayName="Thiago"
        avatarUrl="/api/media/avatar-thiago"
        frame={overlayFrame}
        size={64}
      />,
    );

    expect(
      screen.getByRole('img', { name: 'Avatar de Thiago' }),
    ).toHaveAttribute('src', '/api/media/avatar-thiago');

    const overlayImg = screen.getByRole('img', {
      name: 'Moldura Moldura Estrela',
    });
    expect(overlayImg).toHaveAttribute('src', '/api/media/media-frame-1');
    expect(overlayImg).toHaveStyle({ width: '120.00%', height: '120.00%' });
  });

  it('applies custom config.overlayScale and overlayOffsetX/Y to PNG overlay', () => {
    render(
      <FramedAvatar
        displayName="Thiago"
        avatarUrl="/api/media/avatar-thiago"
        frame={{
          ...overlayFrame,
          config: {
            ...overlayFrame.config,
            overlayScale: 0.45,
            overlayOffsetX: 36,
            overlayOffsetY: -30,
          },
        }}
        size={64}
      />,
    );

    const overlayImg = screen.getByRole('img', {
      name: 'Moldura Moldura Estrela',
    });
    expect(overlayImg).toHaveStyle({
      width: '45.00%',
      height: '45.00%',
      left: '86.00%',
      top: '20.00%',
      transform: 'translate(-50%, -50%)',
    });
  });

  it('renders initials fallback without img tag when avatarUrl is null', () => {
    render(
      <FramedAvatar
        displayName="Thiago"
        avatarUrl={null}
        frame={null}
        size={48}
      />,
    );

    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.getByText('T')).toBeInTheDocument();
  });
});

import { NEON_SUAVE_TOKENS, type AvatarFrameDto } from '@nos/shared';
import type { CSSProperties } from 'react';

export interface FramedAvatarProps {
  displayName: string;
  avatarUrl?: string | null;
  frame?: AvatarFrameDto | null;
  size?: number;
  className?: string;
}

function getInitial(displayName: string): string {
  const trimmed = displayName.trim();
  return trimmed.length > 0 ? trimmed.slice(0, 1).toUpperCase() : 'N';
}

export const DEFAULT_OVERLAY_SCALE = 1.2;
export const MIN_OVERLAY_SCALE = 0.25;
export const MAX_OVERLAY_SCALE = 1.8;

export const DEFAULT_OVERLAY_OFFSET = 0;
export const MIN_OVERLAY_OFFSET = -60;
export const MAX_OVERLAY_OFFSET = 60;

export function resolveOverlayScale(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_OVERLAY_SCALE;
  }
  return Math.min(MAX_OVERLAY_SCALE, Math.max(MIN_OVERLAY_SCALE, value));
}

export function resolveOverlayOffset(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_OVERLAY_OFFSET;
  }
  return Math.min(MAX_OVERLAY_OFFSET, Math.max(MIN_OVERLAY_OFFSET, value));
}

function clampThickness(value: number | undefined): number {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return 3;
  }
  return Math.min(8, Math.max(2, Math.round(value)));
}

function hexWithAlpha(hex: string, alphaHex: string): string {
  return /^#[0-9A-Fa-f]{6}$/.test(hex) ? `${hex}${alphaHex}` : hex;
}

/**
 * Authenticated-only circular avatar with Neon Suave CSS frame rings,
 * optional corner badge, or transparent PNG overlay image.
 * Never render this component on the public showcase route (/).
 */
export function FramedAvatar({
  displayName,
  avatarUrl = null,
  frame = null,
  size = 44,
  className = '',
}: FramedAvatarProps) {
  const config = frame?.config ?? null;
  const borderStyle = config?.borderStyle ?? 'none';
  const thickness = clampThickness(config?.thickness);
  const primary = config?.primaryColor ?? NEON_SUAVE_TOKENS.pink;
  const secondary = config?.secondaryColor ?? primary;
  const glowIntensity = config?.glowIntensity ?? 12;
  const badgeText = config?.badgeText?.trim() || null;

  const wrapperStyle: CSSProperties = {
    width: size,
    height: size,
  };

  let innerPadding = 0;

  if (config) {
    if (borderStyle === 'gradient') {
      wrapperStyle.background = `linear-gradient(135deg, ${primary}, ${secondary})`;
      innerPadding = thickness;
    } else if (borderStyle === 'solid') {
      wrapperStyle.border = `${thickness}px solid ${primary}`;
    } else if (borderStyle === 'double') {
      wrapperStyle.border = `${thickness}px double ${primary}`;
      wrapperStyle.boxShadow = `inset 0 0 0 1px ${secondary}`;
    } else if (borderStyle === 'dashed') {
      wrapperStyle.border = `${thickness}px dashed ${primary}`;
    } else if (borderStyle === 'glow') {
      wrapperStyle.border = `${thickness}px solid ${primary}`;
      wrapperStyle.boxShadow = `0 0 ${glowIntensity}px ${hexWithAlpha(primary, '8C')}`;
    }
  } else {
    wrapperStyle.border = '1px solid var(--nos-border-subtle)';
  }

  const initialFontSize = Math.max(12, Math.round(size * 0.38));
  const overlayScale = resolveOverlayScale(config?.overlayScale);
  const overlayOffsetX = resolveOverlayOffset(config?.overlayOffsetX);
  const overlayOffsetY = resolveOverlayOffset(config?.overlayOffsetY);
  const overlaySizePct = `${(overlayScale * 100).toFixed(2)}%`;
  const overlayLeftPct = `${(50 + overlayOffsetX).toFixed(2)}%`;
  const overlayTopPct = `${(50 + overlayOffsetY).toFixed(2)}%`;

  return (
    <div
      data-frame-style={borderStyle}
      style={{ width: size, height: size }}
      className={`relative inline-flex shrink-0 items-center justify-center ${className}`}
    >
      <div
        style={{
          ...wrapperStyle,
          padding: innerPadding > 0 ? innerPadding : undefined,
        }}
        className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-[var(--nos-canvas)]"
      >
        <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-[var(--nos-elevated)]">
          {avatarUrl ? (
            <img
              src={avatarUrl}
              alt={`Avatar de ${displayName}`}
              className="h-full w-full rounded-full object-cover"
            />
          ) : (
            <span
              style={{ fontSize: initialFontSize }}
              className="font-display font-semibold leading-none text-[var(--nos-ink-primary)] select-none"
            >
              {getInitial(displayName)}
            </span>
          )}
        </div>
      </div>

      {frame?.overlayUrl ? (
        <img
          src={frame.overlayUrl}
          alt={`Moldura ${frame.name}`}
          style={{
            left: overlayLeftPct,
            top: overlayTopPct,
            width: overlaySizePct,
            height: overlaySizePct,
            transform: 'translate(-50%, -50%)',
          }}
          className="pointer-events-none absolute max-w-none object-contain"
        />
      ) : null}

      {badgeText ? (
        <span
          style={{
            backgroundColor: config?.badgeBgColor ?? NEON_SUAVE_TOKENS.pink,
            color: config?.badgeTextColor ?? NEON_SUAVE_TOKENS.canvas,
          }}
          className="absolute -right-1 -bottom-1 inline-flex items-center justify-center rounded-full border border-[var(--nos-canvas)] px-1.5 py-0.5 text-[11px] font-semibold leading-none tracking-[0.02em]"
        >
          {badgeText}
        </span>
      ) : null}
    </div>
  );
}

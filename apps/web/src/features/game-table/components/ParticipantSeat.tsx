import type { HatIdView } from '@pp/contracts';
import type { JSX } from 'react';
import { Avatar, Card, Emoji } from '../../../design-system/index.js';
import type { SeatPosition } from '../seatLayout.js';

export type SeatBadge = 'feather' | 'cape';

export interface ParticipantSeatProps {
  readonly participantId: string;
  readonly displayName: string;
  readonly seat: SeatPosition;
  readonly isDealer: boolean;
  readonly isViewer: boolean;
  /** Conectado ahora mismo; si no, el asiento se atenúa (ADR 0015). */
  readonly online: boolean;
  readonly hat?: HatIdView | null | undefined;
  readonly isFacilitator?: boolean | undefined;
  /** Solo lo recibe el facilitador, y nunca para su propio asiento. */
  readonly onRemove?: (() => void) | undefined;
  /** Igual que `onRemove`: solo el facilitador puede ceder el rol a otro asiento. */
  readonly onMakeFacilitator?: (() => void) | undefined;
  /** null = no ha votado (hueco vacío). */
  readonly card: { readonly hasVoted: boolean; readonly value: string | null } | null;
  readonly badge?: SeatBadge | undefined;
  readonly onClick?: (() => void) | undefined;
  /** Mesa compacta del móvil (docs/06-handoff-diseno.md §8): carta 38×52 y nombre a 10 px. */
  readonly compact?: boolean | undefined;
}

/** Medidas del asiento en la mesa de escritorio y en la compacta del móvil. */
const LOOK = {
  regular: {
    box: 'w-[112px] gap-[7px] rounded-[14px] py-2',
    emptyCard: 'h-[70px] w-[50px] rounded-[7px]',
    nameRow: 'max-w-[108px] gap-1.5 pt-1.5',
    avatar: 24,
    name: 'text-xs',
    crown: 'text-[11px]',
    dealer: 'h-[17px] w-[17px] text-[9px]',
    badge: 'max-w-[104px] px-2 py-[3px] text-[10px]',
    cape: 'h-[74px] w-16',
    feather: 'h-7 w-3',
  },
  compact: {
    box: 'w-[80px] gap-1 rounded-[12px] py-1',
    emptyCard: 'h-[52px] w-[38px] rounded-[6px]',
    nameRow: 'max-w-[78px] gap-1 pt-1',
    avatar: 18,
    name: 'text-[10px]',
    crown: 'text-[10px]',
    dealer: 'h-[14px] w-[14px] text-[8px]',
    badge: 'max-w-[78px] px-1.5 py-[2px] text-[9px]',
    cape: 'h-14 w-12',
    feather: 'h-5 w-2',
  },
} as const;

export function ParticipantSeat(props: ParticipantSeatProps): JSX.Element {
  const voted = props.card?.hasVoted ?? false;
  const revealed = voted && props.card?.value !== null;
  const look = props.compact ? LOOK.compact : LOOK.regular;

  return (
    <div
      className={`absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center ${look.box}`}
      style={{
        left: props.seat.left,
        top: props.seat.top,
        // En la rejilla del móvil la caja de cada asiento se tocaría con la de al lado.
        background: props.compact ? undefined : 'rgba(22,24,38,.42)',
        boxShadow: props.compact ? undefined : 'inset 0 0 0 1px rgba(145,132,217,.14)',
        cursor: props.onClick ? 'pointer' : undefined,
        opacity: props.online ? 1 : 0.45,
      }}
      title={props.online ? undefined : `${props.displayName} está desconectado`}
      // En invierno se posa nieve encima (Snowfall mide los elementos con este atributo).
      data-snow-cap=""
      onClick={props.onClick}
      role={props.onClick ? 'button' : undefined}
    >
      {props.onMakeFacilitator ? (
        <button
          type="button"
          // A la izquierda y por encima: junto al ✕ quedaba debajo de la carta en cuanto votaba.
          className="absolute left-1 top-1 z-10 flex h-5 w-5 items-center justify-center rounded-full text-[10px]"
          style={{ background: 'rgba(22,24,38,.85)', color: 'var(--color-neutral-100)' }}
          aria-label={`Hacer facilitador a ${props.displayName}`}
          title={`Hacer facilitador a ${props.displayName}`}
          onClick={(event) => {
            event.stopPropagation();
            props.onMakeFacilitator?.();
          }}
        >
          <Emoji emoji="🔑" />
        </button>
      ) : null}
      {props.onRemove ? (
        <button
          type="button"
          className="absolute right-1 top-1 z-10 flex h-5 w-5 items-center justify-center rounded-full text-[10px]"
          style={{ background: 'rgba(22,24,38,.85)', color: 'var(--color-neutral-100)' }}
          aria-label={`Quitar a ${props.displayName}`}
          onClick={(event) => {
            event.stopPropagation();
            props.onRemove?.();
          }}
        >
          ✕
        </button>
      ) : null}
      {props.badge === 'feather' ? <FeatherOverlay size={look.feather} /> : null}
      {props.badge === 'cape' ? <CapeOverlay size={look.cape} /> : null}

      {voted ? (
        <Card
          label={props.card?.value ?? ''}
          state={revealed ? 'revealed' : 'face-down'}
          size={props.compact ? 'xs' : 'sm'}
        />
      ) : (
        <div
          className={`border border-dashed ${look.emptyCard}`}
          style={{ borderColor: 'var(--pp-line)' }}
        />
      )}

      {/* pt reserva el hueco del sombrero para que no pise la carta de encima. */}
      <div className={`flex items-center ${look.nameRow}`}>
        <Avatar seed={props.participantId} size={look.avatar} animated hat={props.hat} />
        <span className={`truncate ${look.name}`} style={{ color: 'var(--color-neutral-100)' }}>
          {props.isViewer ? 'Tú' : props.displayName}
        </span>
        {props.isFacilitator ? (
          <span
            className={`flex-none ${look.crown}`}
            role="img"
            aria-label="Facilitador"
            title="Facilitador"
          >
            <Emoji emoji="👑" />
          </span>
        ) : null}
        {props.isDealer ? (
          <span
            className={`flex flex-none items-center justify-center rounded-full font-bold ${look.dealer}`}
            style={{ background: 'var(--color-neutral-200)', color: '#1b1d2c' }}
          >
            D
          </span>
        ) : null}
      </div>

      {props.badge === 'feather' ? (
        <span
          className={`truncate rounded-full border ${look.badge}`}
          style={{ borderColor: 'var(--color-neutral-400)', color: 'var(--color-neutral-100)' }}
        >
          <Emoji emoji="🐔" /> Cobarde
        </span>
      ) : null}
      {props.badge === 'cape' ? (
        <span
          className={`truncate rounded-full border ${look.badge}`}
          style={{ borderColor: 'var(--color-accent-400)', color: 'var(--color-accent-200)' }}
        >
          <Emoji emoji="🦸" /> Valiente
        </span>
      ) : null}
    </div>
  );
}

/**
 * Plumas de gallina para el voto más alto. Caen a los lados de la carta, por delante de ella, y se
 * mecen como cae una pluma de verdad en vez de girar sobre sí mismas: girando parecían huevos.
 */
const FEATHERS = [
  { left: '4%', top: -10, delay: '0s', duration: '3.4s', mirrored: false },
  { left: '78%', top: -4, delay: '1.2s', duration: '3.8s', mirrored: true },
  { left: '12%', top: 18, delay: '2.3s', duration: '3.6s', mirrored: true },
] as const;

function FeatherOverlay({ size }: { readonly size: string }): JSX.Element {
  return (
    <div className="pointer-events-none absolute inset-0 z-[1]" aria-hidden="true">
      {FEATHERS.map((feather) => (
        <span
          key={feather.left}
          className="pp-feather absolute"
          style={{
            left: feather.left,
            top: feather.top,
            animationDuration: feather.duration,
            animationDelay: feather.delay,
          }}
        >
          <FeatherShape size={size} mirrored={feather.mirrored} />
        </span>
      ))}
    </div>
  );
}

/** Pluma vista de lado: vexilo asimétrico con una muesca, barbas, plumón en la base y cañón. */
const FEATHER_STROKES = [
  {
    d: 'M8.4 26 4.2 22.4M8.6 17.5 3.6 13.6M8.8 10.5 5.2 7.6M8.5 25 12.6 19.6M8.7 16 13 11',
    color: 'var(--color-neutral-400)',
    width: 0.6,
    opacity: 1,
  },
  {
    d: 'M7.9 32.2C5.6 32.8 4.4 34.6 4 36.4M8.3 32.6C10.4 33.4 11.4 35 11.6 36.6',
    color: 'var(--color-neutral-200)',
    width: 1.2,
    opacity: 0.7,
  },
  { d: 'M8.1 38.6C8.3 28 8.6 15 9 2.6', color: 'var(--color-neutral-500)', width: 0.9, opacity: 1 },
] as const;

function FeatherShape(props: { readonly size: string; readonly mirrored: boolean }): JSX.Element {
  return (
    <svg
      viewBox="0 0 16 40"
      className={`block ${props.size}`}
      style={{ transform: props.mirrored ? 'scaleX(-1)' : undefined }}
    >
      <path
        d="M9 1.5C4 6 1.5 13 2.5 19L6 20.5 3 23C3.5 27 5.5 30.5 7.6 32.5H8.6C11.5 29 14.5 22 13.8 14 13.2 8 11 4 9 1.5Z"
        fill="var(--color-neutral-100)"
      />
      {FEATHER_STROKES.map((stroke) => (
        <path
          key={stroke.d}
          d={stroke.d}
          stroke={stroke.color}
          strokeWidth={stroke.width}
          strokeLinecap="round"
          fill="none"
          opacity={stroke.opacity}
        />
      ))}
    </svg>
  );
}

function CapeOverlay({ size }: { readonly size: string }): JSX.Element {
  return (
    <div
      className={`pointer-events-none absolute left-1/2 top-1.5 opacity-85 ${size}`}
      style={{
        background: 'linear-gradient(180deg, var(--color-accent-600), var(--color-accent-800))',
        clipPath: 'polygon(50% 0,100% 8%,86% 100%,50% 84%,14% 100%,0 8%)',
        transformOrigin: '50% 8%',
        animation: 'ppCapa 2.4s ease-in-out infinite',
      }}
      aria-hidden="true"
    />
  );
}

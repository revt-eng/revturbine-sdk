'use client';

import {
  BannerSlot,
  type BannerSlotProps,
  ButtonSlot,
  type ButtonSlotProps,
  InPageSlot,
  type InPageSlotProps,
  ModalSlot,
  type ModalSlotProps,
  ToastSlot,
  type ToastSlotProps,
} from '../placements';
import type { PersonalizationContext, ResolvedContent } from '../placements/types';
import { usePlacementPersonalization } from '../placements/usePlacementPersonalization';
import { useResolvedContent } from '../placements/useResolvedContent';

type SurfacePersonalizationProps = {
  userId?: string;
  personalization?: PersonalizationContext;
  personalizationRefreshKey?: string | number;
};

/**
 * The surface's content with its variables written in, or `null` when a
 * variable the Playbook declares has no usable value and no fallback: the
 * message is then withheld and the surface renders nothing (ST-11960).
 */
function useResolvedSurfaceContent(
  content: ResolvedContent,
  options: SurfacePersonalizationProps,
): ResolvedContent | null {
  const personalization = usePlacementPersonalization({
    userId: options.userId,
    personalization: options.personalization,
    refreshKey: options.personalizationRefreshKey,
  });
  const resolution = useResolvedContent(content, personalization);
  return resolution.status === 'resolved' ? resolution.content : null;
}

export type ButtonSurfaceProps = ButtonSlotProps & SurfacePersonalizationProps;

export function ButtonSurface({
  userId,
  personalization,
  personalizationRefreshKey,
  ...props
}: ButtonSurfaceProps) {
  const content = useResolvedSurfaceContent(props.content, {
    userId,
    personalization,
    personalizationRefreshKey,
  });
  return content ? <ButtonSlot {...props} content={content} /> : null;
}

export type InPageSurfaceProps = InPageSlotProps & SurfacePersonalizationProps;

export function InPageSurface({
  userId,
  personalization,
  personalizationRefreshKey,
  ...props
}: InPageSurfaceProps) {
  const content = useResolvedSurfaceContent(props.content, {
    userId,
    personalization,
    personalizationRefreshKey,
  });
  return content ? <InPageSlot {...props} content={content} /> : null;
}

export type BannerSurfaceProps = BannerSlotProps & SurfacePersonalizationProps;

export function BannerSurface({
  userId,
  personalization,
  personalizationRefreshKey,
  ...props
}: BannerSurfaceProps) {
  const content = useResolvedSurfaceContent(props.content, {
    userId,
    personalization,
    personalizationRefreshKey,
  });
  return content ? <BannerSlot {...props} content={content} /> : null;
}

export type ModalSurfaceProps = ModalSlotProps & SurfacePersonalizationProps;

export function ModalSurface({
  userId,
  personalization,
  personalizationRefreshKey,
  ...props
}: ModalSurfaceProps) {
  const content = useResolvedSurfaceContent(props.content, {
    userId,
    personalization,
    personalizationRefreshKey,
  });
  return content ? <ModalSlot {...props} content={content} /> : null;
}

export type ToastSurfaceProps = ToastSlotProps & SurfacePersonalizationProps;

export function ToastSurface({
  userId,
  personalization,
  personalizationRefreshKey,
  ...props
}: ToastSurfaceProps) {
  const content = useResolvedSurfaceContent(props.content, {
    userId,
    personalization,
    personalizationRefreshKey,
  });
  return content ? <ToastSlot {...props} content={content} /> : null;
}
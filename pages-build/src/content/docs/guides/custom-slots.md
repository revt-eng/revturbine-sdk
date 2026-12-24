---
title: Custom Slot Types
description: Choose a React placement slot or render your own UI with the headless SDK.
sidebar:
  order: 7
---

For new React integrations, choose the component that matches where the placement appears.

- [`Gate`](/guides/placements/#gate) wraps a feature and shows its configured placement when access is denied.
- [`InlineSlot`](/guides/placements/#inline-slot) shows a placement at a named position in your page layout.
- [`OverlaySlot`](/guides/placements/#overlay-slot) shows toasts, modals, and app-wide banners. Mount it once at the app root.

If your application renders its own placement UI, use the headless [`PlacementController`](/guides/headless-api/#placementcontroller) to resolve placements and report impressions and interactions.

## Built-In Slot Types

See the [Component Gallery](/components/) for built-in renderers and examples. The [Playground](/playground/) has live demos.

## Registering a Custom Slot

Existing `<Slot>` integrations can register custom renderers with a `PlacementSlotType` definition.

```tsx
import { PlacementTypeRegistry, useRevTurbineTheme } from '@revturbine/sdk';
import type { PlacementSlotProps } from '@revturbine/sdk';

// 1. Define the component
function FeedbackWidget({ content, onDismiss, onCtaClick, exposureRef }: PlacementSlotProps) {
  const theme = useRevTurbineTheme();
  return (
    <div ref={exposureRef} className="feedback-widget" style={{ color: theme.colors.text }}>
      <p>{content?.body}</p>
      <div>
        <button onClick={onCtaClick}>{content?.cta_label ?? 'Submit'}</button>
        <button onClick={onDismiss}>Not now</button>
      </div>
    </div>
  );
}

// 2. Register it
const registry = new PlacementTypeRegistry();

registry.register({
  id: 'custom:feedback-widget',
  label: 'Feedback Widget',
  description: 'In-app feedback collection prompt',
  // in_page is the component type for an inline renderer.
  componentType: 'in_page',
  component: FeedbackWidget,
  priority: 10,
  // The template id lives on the decision's surface, not at the top level.
  accepts: (output) => output.surface.template === 'feedback_v1',
});
```

### Registration Fields

| Field | Type | Required | Description |
|---|---|---|---|
| `id` | `string` | ✅ | Unique identifier (prefix with `custom:`) |
| `label` | `string` | ✅ | Human-readable label (shown in the dashboard) |
| `description` | `string` | ✅ | What this slot type does |
| `componentType` | `RevTurbineComponentType` | ✅ | Canonical component type |
| `component` | `ComponentType<PlacementSlotProps>` | ✅ | React component to render |
| `accepts` | `(output) => boolean` | — | Predicate to match specific placements |
| `priority` | `number` | — | Higher = evaluated first (default: 0) |
| `defaultProps` | `Partial<PlacementSlotProps>` | — | Default props merged into component |

## PlacementSlotProps Contract

Legacy registry renderers receive these props:

```ts
interface PlacementSlotProps {
  placement: PlacementOutput;
  content: ResolvedContent;
  uiPath: PlacementUiPath;
  promotion?: PlacementPromotion;

  // Renderer callbacks
  onCtaClick: () => void;
  onSecondaryCtaClick?: () => void;
  onDismiss: () => void;
  onRemindLater?: () => void;

  visible: boolean;
  className?: string;
  style?: React.CSSProperties;
  exposureRef?: (element: Element | null) => void;
}
```

:::caution
Never narrow the `PlacementSlotProps` interface — only extend it. Custom slots should accept all props even if they don't use them.
:::

## Using the Registry

The legacy `<Slot>` component, also exported as `SurfaceSlotComponent`, accepts the registry as a prop.

```tsx
<Slot
  id="feedback_slot"
  surfaceTemplateIds={['feedback_v1']}
  registry={registry}
/>
```

The SDK evaluates registered types by priority, calling `accepts()` on each until one matches.

## Theme Integration

Legacy registry renderers obtain the active theme with `useRevTurbineTheme()`:

```tsx
function CustomCard({ content, onCtaClick }: PlacementSlotProps) {
  const theme = useRevTurbineTheme();
  return (
    <div style={{
      background: theme.colors.surface,
      borderRadius: theme.shape.borderRadius,
      border: `1px solid ${theme.colors.surfaceBorder}`,
      fontFamily: theme.typography.fontFamily,
      color: theme.colors.text,
      padding: 16,
    }}>
      <h3 style={{ fontSize: theme.typography.fontSizeHeader }}>
        {content?.header}
      </h3>
      <p>{content?.body}</p>
      <button
        style={{
          background: theme.colors.primary,
          color: theme.colors.primaryText,
          borderRadius: theme.shape.borderRadiusSmall,
        }}
        onClick={() => onCtaClick()}
      >
        {content?.cta_label}
      </button>
    </div>
  );
}
```

## Next Steps

- [Theming Guide](/guides/theming/) — customize colors, typography, and shapes
- [Component Gallery](/components/) — built-in slot demos
- [API Reference](/api/) — legacy `PlacementTypeRegistry` and `PlacementSlotProps` reference

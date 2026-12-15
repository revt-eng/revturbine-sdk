import { useMemo } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { mountedSlotPlaybook } from '../harness/fixtures/mounted-slot-playbook';
import { RevTurbineProvider } from '../react/RevTurbineProvider';
import { useRevTurbine } from '../react/useRevTurbine';
import { InlineSlot, OverlaySlot } from './MountedSlots';

function SaveButton() {
  const { sdk } = useRevTurbine();
  return <button onClick={() => sdk?.moment('saved')}>Save changes</button>;
}

function MountedSlotExample({ named = false, inline = false }) {
  const options = useMemo(() => ({
    tenantId: 'sdk_fixture', runtimeMode: 'local_only' as const, publicKey: 'local_fixture',
    localRuntime: { playbook: mountedSlotPlaybook(named) }, anonymousTelemetry: false,
    user: { id: 'storybook-user' },
  }), [named]);
  return <RevTurbineProvider options={options}>
    {inline ? <InlineSlot id="sidebar" fallback="No placement selected." /> :
      <><SaveButton /><OverlaySlot /></>}
  </RevTurbineProvider>;
}

const meta = { title: 'SDK/Placements/Mounted slots', component: MountedSlotExample } satisfies Meta<typeof MountedSlotExample>;
export default meta;
type Story = StoryObj<typeof meta>;

export const OnMount: Story = {};
export const AfterSave: Story = { args: { named: true } };
export const InlineFallback: Story = { args: { inline: true } };

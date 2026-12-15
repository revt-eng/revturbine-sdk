import { PlaybookSchema } from '@revt-eng/schema';

export function mountedSlotPlaybook(named = false) {
  return PlaybookSchema.parse({
    artifact_type: 'playbook', format_version: '1.0.0', tenant_id: 'sdk_fixture',
    environment_id: 'production',
    playbook_handle: 'default', playbook_version_id: null,
    exported_at: '2026-12-10T00:00:00.000Z', schema_version: '0.1.564', plans: [],
    entitlements: [], entitlement_rules: [], segments: [], content_ui_paths: [],
    placements: [{ id: 'feedback', name: 'Feedback', category: 'fixed', qualifier: 'none_always_on',
      ...(named ? { moment: { type: 'named', names: ['saved'] } } : {}),
      order: 0, trigger: { type: 'surface_render', slot_id: 'overlay' }, payloads: [{ id: 'feedback-toast', name: 'Feedback',
        target: { plan_ids: [], segment_chips: [] },
        surfaces: [{ template_id: 'toast', fields: { message: 'How did it go?', duration: '0' },
          ctas: [{ label: 'Send feedback', path: 'custom', config: { handle: 'send_feedback' }, role: 'engage' }] }],
      }] }],
  });
}

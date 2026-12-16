import { DEFAULT_SETTINGS, type Settings, type Tool } from './types';

/** The unchanged GPU recipe; automatic triage may select CPU with the same weights and overlap. */
export const SEPARATION_PROFILE = {
  id: 'htdemucs-webgpu-25-v1',
  backend: 'webgpu',
  overlap: 0.25,
} as const;

export function settingsForTool(tool: Tool, settings: Settings = DEFAULT_SETTINGS): Settings {
  return tool === 'tempo' ? { ...settings } : {
    ...settings,
    backend: settings.backend,
    overlap: SEPARATION_PROFILE.overlap,
  };
}

import { useEffect } from 'react';
import { usePhoneLayout } from './usePhoneLayout';
import type { Backend } from '../core/types';
import type { DevicePlan } from '../core/device';
import { Cpu } from './icons';
import './device-check.css';

export function DeviceCheck({ plan, requested, busy, onInspect, onBackend }: {
  plan?: DevicePlan; requested: Backend; busy: boolean;
  onInspect: () => Promise<unknown>; onBackend: (backend: Backend) => void;
}) {
  const phone = usePhoneLayout();
  useEffect(() => { void onInspect(); }, [onInspect]);
  if (phone) return null;
  const limit = plan?.maxDuration === 600 ? '10 minutes' : `${plan?.maxDuration} seconds`;
  return <section className="device-check" aria-label="Device processing check">
    <h2 className="device-check-title"><Cpu size={19} aria-hidden="true" />Processing settings</h2>
    <div className="device-check-row">
      <div className="device-check-summary">
        <strong>{plan?.label ?? 'Checking this device…'}</strong>
        {plan?.allowed && <span>{plan.backend === 'webgpu' ? 'GPU' : 'CPU'} · {limit} max{plan.lowMemory && ' · Reduced memory use'}</span>}
      </div>
      <div className="device-check-controls"><label>Processing<select aria-label="Processing mode" value={requested} disabled={busy} onChange={event => onBackend(event.target.value as Backend)}><option value="auto">Automatic</option><option value="webgpu">GPU</option><option value="wasm">CPU · slower</option></select></label></div>
    </div>
    {plan && !plan.allowed && <p>{plan.reason}</p>}
    {plan?.allowed && plan.recovering && <p>The previous run stopped early.</p>}
    {plan?.allowed && plan.capabilities.mobile && <p>Separation may exceed your device’s memory.</p>}
    {busy && <p>Keep this tab visible while processing.</p>}
  </section>;
}

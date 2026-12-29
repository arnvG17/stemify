import { useEffect } from 'react';
import type { DevicePlan } from '../core/device';
import { Cpu } from './icons';
import './device-check.css';

export function DeviceCheck({ plan, onInspect }: {
  plan?: DevicePlan;
  onInspect: () => Promise<unknown>;
}) {
  useEffect(() => { void onInspect(); }, [onInspect]);
  if (!plan || (plan.allowed && !plan.recovering)) return null;
  return <section className="device-check" aria-label="Device processing check">
    <h2 className="device-check-title"><Cpu size={19} aria-hidden="true" />{plan.label}</h2>
    <p>{plan.reason}</p>
  </section>;
}

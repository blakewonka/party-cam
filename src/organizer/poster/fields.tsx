import { useId, type ReactNode } from 'react';
import { SegmentedControl } from '@openai/apps-sdk-ui/components/SegmentedControl';

export const Row = ({ label, htmlFor, children }: { label: string; htmlFor?: string; children: ReactNode }) => (
  <div>
    {htmlFor ? <label htmlFor={htmlFor} className="block text-sm font-medium mb-1.5">{label}</label> : <div className="text-sm font-medium mb-1.5">{label}</div>}
    {children}
  </div>
);

const SWATCHES = ['#000000', '#ffffff', '#ffd60a', '#e8442e', '#ff4fa3', '#7c8cff', '#1f7a5c', '#101022'];
export function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (color: string) => void }) {
  const id = useId();
  return (
    <Row label={label} htmlFor={id}>
      <div className="flex items-center gap-1.5">
        <input id={id} type="color" value={value} onChange={(e) => onChange(e.target.value)} className="appearance-auto size-9 shrink-0 cursor-pointer rounded-lg bg-transparent p-0" />
        <div className="flex flex-1 justify-between">
          {SWATCHES.map((color) => (
            <button key={color} type="button" aria-label={`${label} ${color}`} aria-pressed={color === value} onClick={() => onChange(color)}
              className="press size-7 rounded-full border border-strong aria-pressed:outline-2 aria-pressed:outline-offset-1 aria-pressed:outline-solid aria-pressed:outline-(--color-text)" style={{ background: color }} />
          ))}
        </div>
      </div>
    </Row>
  );
}

interface SliderProps { label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (value: number) => void }
export function SliderField({ label, value, min, max, step = 1, unit = '', onChange }: SliderProps) {
  const id = useId();
  return (
    <div>
      <div className="flex justify-between text-sm mb-1"><label htmlFor={id} className="font-medium">{label}</label><output htmlFor={id} className="text-secondary tabular-nums">{Math.round(value * 10) / 10}{unit}</output></div>
      <input id={id} type="range" min={min} max={max} step={step} value={Math.min(max, Math.max(min, value))} onChange={(e) => onChange(Number(e.target.value))} className="appearance-auto w-full h-8 accent-(--color-text)" />
    </div>
  );
}

export const Choice = <T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (value: T) => void }) => (
  <Row label={label}>
    <SegmentedControl value={value} onChange={onChange} aria-label={label} size="xl" block>
      {options.map(([option, name]) => <SegmentedControl.Option key={option} value={option}>{name}</SegmentedControl.Option>)}
    </SegmentedControl>
  </Row>
);

export function SelectField<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (value: T) => void }) {
  const id = useId();
  return (
    <Row label={label} htmlFor={id}>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value as T)} className="appearance-auto w-full h-10 rounded-lg border border-default bg-surface px-2.5 text-default">
        {options.map(([option, name]) => <option key={option} value={option}>{name}</option>)}
      </select>
    </Row>
  );
}

import { InfoTip } from "./Explain.jsx";
import { SettingLockButton } from "./Toggles.jsx";
import { useSettingLock } from "../state/settingLocks.js";
import { shaperDivisions } from "../lib/shapes.js";

// One control for every rate or time in the synth. They all follow the BPM,
// so it is a note length: "every 1/4" for a rate (one cycle per quarter
// note), "1/4" for a time. `kind` "rate" or "time" picks the wording.
// `choices` limits the note lengths offered (the delay stops at a half note).
// `lock`: its single-setting lock key (a padlock; off while locked).
export function RateControl({ kind = "rate", division, label, onChange, disabled: disabledByOwner = false, info, choices = Object.keys(shaperDivisions), lock }) {
  const isRate = kind === "rate";
  const [locked] = useSettingLock(lock);
  const disabled = disabledByOwner || locked;
  return (
    <label className="rate-control">
      <span className="control-label">
        {info ? (
          <InfoTip id={info} value={division}>
            {label}
          </InfoTip>
        ) : (
          label
        )}
        <SettingLockButton lockKey={lock} label={typeof label === "string" ? label : undefined} />
      </span>
      <select value={division} disabled={disabled} onChange={(e) => onChange({ sync: true, division: e.target.value })} aria-label={`${label}, as a note length at the BPM`}>
        {choices.map((id) => (
          <option key={id} value={id}>
            {isRate ? `every ${shaperDivisions[id].label}` : shaperDivisions[id].label}
          </option>
        ))}
      </select>
    </label>
  );
}

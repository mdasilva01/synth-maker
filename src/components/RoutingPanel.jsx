import { ArrowRight, Plus, X } from "lucide-react";
import { SliderControl } from "./Controls.jsx";
import { InfoTip } from "./Explain.jsx";
import { builtinSources, defaultRouteAmounts, getModTarget, getModulatorLabel, getSourceInfo, maxRoutes, modTargets } from "../lib/modulation.js";

// Every route in the patch: source -> target with an amount in the target's
// units. This is the one place routes are edited.
export function RoutingPanel({ modulation, onChange, disabled = false }) {
  const { modulators, routes } = modulation;

  function updateRoute(index, changes) {
    onChange({
      modulators,
      routes: routes.map((route, i) => {
        if (i !== index) return route;
        const next = { ...route, ...changes };
        // Changing the target keeps the same share of the new range.
        if (changes.target && changes.target !== route.target) {
          next.amount = (route.amount / getModTarget(route.target).range) * getModTarget(changes.target).range;
        }
        return next;
      }),
    });
  }

  function removeRoute(index) {
    onChange({ modulators, routes: routes.filter((_, i) => i !== index) });
  }

  function addRoute() {
    const source = modulators[0]?.id ?? "velocity";
    onChange({ modulators, routes: [...routes, { source, target: "filter", amount: defaultRouteAmounts.filter }] });
  }

  return (
    <div className="mod-matrix">
      {routes.length === 0 ? (
        <p className="section-note">No routes yet.</p>
      ) : (
        <div className="choice-label mod-matrix-head">
          <InfoTip id="routeSource">Source</InfoTip>
          <ArrowRight size={11} aria-hidden="true" />
          <InfoTip id="routeTarget">Target</InfoTip>
        </div>
      )}

      {routes.map((route, index) => {
        const target = getModTarget(route.target);
        const source = getSourceInfo(route.source, modulators);
        const on = route.enabled !== false;
        // A route from a modulator that is switched off is silent too.
        const sourceModulator = modulators.find((item) => item.id === route.source);
        const sourceOff = sourceModulator && sourceModulator.enabled === false;
        const sounding = on && !sourceOff;
        return (
          <div key={index} className={`mod-slot ${sounding ? "" : "is-off"}`}>
            <div className="mod-slot-route">
              <button
                type="button"
                className={`toggle mod-slot-power ${sounding ? "active" : ""} ${on && sourceOff ? "held-off" : ""}`}
                onClick={() => updateRoute(index, { enabled: !on })}
                disabled={disabled}
                aria-pressed={on}
                aria-label={`Route ${index + 1} ${sounding ? "on" : "off"}`}
                title={on && sourceOff ? `This route is on, but ${getModulatorLabel(route.source)} is off` : undefined}
              >
                {sounding ? "On" : "Off"}
              </button>
              <select value={route.source} disabled={disabled} onChange={(e) => updateRoute(index, { source: e.target.value })} title={source?.note} aria-label={`Route ${index + 1} source`}>
                {modulators.length > 0 && (
                  <optgroup label="Modulators">
                    {modulators.map((modulator) => (
                      <option key={modulator.id} value={modulator.id}>
                        {getModulatorLabel(modulator.id)}
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="Playing">
                  {builtinSources.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </optgroup>
              </select>
              <ArrowRight size={12} className="mod-slot-arrow" aria-hidden="true" />
              <select value={route.target} disabled={disabled} onChange={(e) => updateRoute(index, { target: e.target.value })} aria-label={`Route ${index + 1} target`}>
                {modTargets.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
              <button type="button" className="mod-slot-remove" onClick={() => removeRoute(index)} disabled={disabled} title="Remove route" aria-label={`Remove route ${index + 1}`}>
                <X size={12} />
              </button>
            </div>
            <SliderControl
              info="routeAmount"
              label="Amount"
              value={Number(route.amount.toFixed(target.decimals))}
              min={-target.range}
              max={target.range}
              step={target.step}
              unit={target.unit}
              decimals={target.decimals}
              disabled={disabled}
              onChange={(amount) => updateRoute(index, { amount })}
            />
          </div>
        );
      })}

      <button type="button" className="patch-button mod-add" onClick={addRoute} disabled={disabled || routes.length >= maxRoutes}>
        <Plus size={13} />
        Add route
      </button>
    </div>
  );
}

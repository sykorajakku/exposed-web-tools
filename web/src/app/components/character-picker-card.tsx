"use client";

import { useRef, useState } from "react";
import { rosterSpecialization, rosterSpecializations } from "@/app/actions";
import CharacterCard from "@/app/components/character-card";
import type { Character, LockedSpecialization, Specialization } from "@/lib/battlenet";

export default function CharacterPickerCard({
  rosterId,
  character,
  selected,
  initialLock,
}: {
  rosterId: string;
  character: Character;
  selected: boolean;
  initialLock?: LockedSpecialization;
}) {
  const [lockedSpec, setLockedSpec] = useState(initialLock);
  const [options, setOptions] = useState<Specialization[]>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const [iconLoading, setIconLoading] = useState(false);
  const [iconError, setIconError] = useState<string>();
  const [iconUnavailable, setIconUnavailable] = useState(false);
  const iconRequest = useRef(0);
  const key = `${character.realmSlug}:${character.id}`;
  const displayed = lockedSpec
    ? { ...character, spec: lockedSpec.name, icon: lockedSpec.icon, lockedSpec }
    : character;

  async function loadOptions() {
    setLoading(true);
    setError(undefined);
    try {
      const result = await rosterSpecializations(rosterId, character.classId);
      if ("error" in result) setError(result.error);
      else setOptions(result.specializations);
    } catch (cause) {
      console.error("Could not load specializations:", cause);
      setError("Could not load specializations. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  async function selectSpec(spec: Specialization | undefined) {
    const request = ++iconRequest.current;
    setIconError(undefined);
    setIconUnavailable(false);
    setIconLoading(false);
    if (!spec) {
      setLockedSpec(undefined);
      return;
    }
    if (spec.id === initialLock?.id) {
      setLockedSpec(initialLock);
      return;
    }
    setLockedSpec({ ...spec, icon: null });
    setIconLoading(true);
    try {
      const result = await rosterSpecialization(rosterId, character.classId, spec.id);
      if (request !== iconRequest.current) return;
      if ("error" in result) setIconError(result.error);
      else {
        setLockedSpec(result.specialization);
        setIconUnavailable(!result.specialization.icon);
      }
    } catch (cause) {
      if (request !== iconRequest.current) return;
      console.error("Could not load specialization icon:", cause);
      setIconError("Could not load the specialization icon. Please try again.");
    } finally {
      if (request === iconRequest.current) setIconLoading(false);
    }
  }

  return (
    <div className="character-picker-card">
      <CharacterCard character={displayed} selection={{ value: key, checked: selected }} />
      <input type="hidden" name={`spec:${key}`} value={lockedSpec?.id ?? ""} />
      <div className="character-spec-control">
        {options ? (
          <label>
            <span>Specialization for this roster</span>
            <select
              value={lockedSpec?.id ?? ""}
              onChange={(event) => {
                const spec = options.find((option) => String(option.id) === event.target.value);
                void selectSpec(spec);
              }}
            >
              <option value="">Use active specialization</option>
              {lockedSpec && !options.some((spec) => spec.id === lockedSpec.id) && (
                <option value={lockedSpec.id}>{lockedSpec.name} (locked)</option>
              )}
              {options.map((spec) => <option key={spec.id} value={spec.id}>{spec.name}</option>)}
            </select>
          </label>
        ) : (
          <button type="button" onClick={loadOptions} disabled={loading}>
            {loading ? "Loading specializations…" : lockedSpec ? "Change locked spec" : "Lock specialization"}
          </button>
        )}
        {lockedSpec && <button type="button" onClick={() => void selectSpec(undefined)}>Use active spec</button>}
        {iconLoading && <p role="status">Loading specialization icon…</p>}
        {iconUnavailable && <p>Battle.net did not provide an icon for this specialization.</p>}
        {iconError && <><p role="alert">{iconError}</p><button type="button" onClick={() => void selectSpec(lockedSpec)}>Retry icon</button></>}
        {error && <p role="alert">{error}</p>}
      </div>
    </div>
  );
}

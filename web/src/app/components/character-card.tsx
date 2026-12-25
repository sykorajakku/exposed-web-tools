import Image from "next/image";
import type { CSSProperties } from "react";
import type { SavedCharacter } from "@/lib/battlenet";

const classColors: Record<number, string> = {
  1: "#c69b6d",
  2: "#f48cba",
  3: "#aad372",
  4: "#fff468",
  5: "#ffffff",
  6: "#c41e3a",
  7: "#58a4ff",
  8: "#3fc7eb",
  9: "#b9a2ff",
  10: "#00d8a2",
  11: "#ff9c36",
  12: "#d18cff",
  13: "#4ec6a6",
};

export default function CharacterCard({
  character,
  selection,
  armoryUrl,
}: {
  character: SavedCharacter;
  selection?: { value: string; checked: boolean };
  armoryUrl?: string;
}) {
  const color = character.classId === undefined ? "#c4c5ca" : classColors[character.classId] ?? "#c4c5ca";
  const style = { "--class-color": color } as CSSProperties;
  const content = (
    <>
      <span className="character-choice-icon">
        {character.icon ? <Image src={character.icon} alt="" width={52} height={52} unoptimized /> : <span aria-hidden="true">{character.className?.slice(0, 1) || "?"}</span>}
      </span>
      <span className="character-choice-details">
        <span className="character-choice-name">
          {!selection && armoryUrl ? (
            <a href={armoryUrl} target="_blank" rel="noopener noreferrer" aria-label={`${character.name} – ${character.realm}, open World of Warcraft Armory in a new tab`}>
              {character.name} <span aria-hidden="true">↗</span>
            </a>
          ) : character.name} <span>– {character.realm}</span>
        </span>
        <span className="character-choice-class">
          {character.className ?? "Class unavailable"} <span> / </span> {character.spec ?? (character.detailsSkipped ? "Details not fetched" : character.profileUnavailable ? "Profile unavailable" : "No specialization")}
          {character.lockedSpec && (
            <svg className="character-spec-lock" viewBox="0 0 16 16" role="img" aria-label="Specialization locked">
              <rect x="3.5" y="7" width="9" height="7" rx="1.5" />
              <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
            </svg>
          )}
          {character.detailsSkipped && (character.spec || character.itemLevel !== null) ? " (saved)" : ""}
        </span>
        <span className="character-choice-stats">
          <span><strong>{character.level ?? "—"}</strong> LEVEL</span>
          <span><strong>{character.itemLevel ?? "—"}</strong> ITEM LEVEL</span>
        </span>
      </span>
    </>
  );
  if (selection) {
    return (
      <label className="character-choice" style={style}>
        <input type="checkbox" name="character" value={selection.value} defaultChecked={selection.checked} />
        {content}
      </label>
    );
  }
  return <div className="character-choice character-choice-readonly" style={style}>{content}</div>;
}

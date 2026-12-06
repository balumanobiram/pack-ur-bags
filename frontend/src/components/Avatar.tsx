import { avatarColour, initials } from "../lib/look";

const SIZES = {
  sm: "h-7 w-7 text-[10px]",
  md: "h-9 w-9 text-xs",
  lg: "h-12 w-12 text-sm",
};

export interface Person {
  name: string;
  /** A member's colour (hex); without it a pastel colour is picked from the name. */
  color?: string;
}

export function Avatar({ name, color, size = "md", className = "" }: Person & { size?: keyof typeof SIZES; className?: string }) {
  return (
    <span
      className={`inline-grid shrink-0 place-items-center rounded-full font-bold ring-2 ring-white dark:ring-stone-900 ${SIZES[size]} ${color ? "text-white" : avatarColour(name)} ${className}`}
      style={color ? { backgroundColor: color } : undefined}
      title={name}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  );
}

/** Overlapping avatars, like "who's going" on a trip card. */
export function AvatarStack({ people, max = 4 }: { people: Person[]; max?: number }) {
  const shown = people.slice(0, max);
  const extra = people.length - shown.length;
  return (
    <span className="flex -space-x-2" aria-label={people.map((p) => p.name).join(", ")}>
      {shown.map((person, index) => <Avatar key={`${person.name}-${index}`} {...person} size="sm" />)}
      {extra > 0 && (
        <span className="inline-grid h-7 w-7 place-items-center rounded-full bg-stone-100 text-[10px] font-bold text-stone-600 ring-2 ring-white dark:bg-stone-800 dark:text-stone-300 dark:ring-stone-900">
          +{extra}
        </span>
      )}
    </span>
  );
}

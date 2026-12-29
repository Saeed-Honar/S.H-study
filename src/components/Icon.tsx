import { getIcon } from "../core/icons";

interface IconProps {
  name: string;
  className?: string;
}

export function Icon({ name, className = "ico-slot-sm" }: IconProps) {
  const svg = getIcon(name);
  if (!svg) return null;
  return (
    <span
      className={className}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

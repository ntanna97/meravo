import Link from "next/link";
import { Icon } from "./identity";
export function EmptyState({
  icon,
  title,
  description,
  href,
  action,
}: {
  icon: string;
  title: string;
  description: string;
  href: string;
  action: string;
}) {
  return (
    <div className="empty-state">
      <Icon name={icon} />
      <h2>{title}</h2>
      <p>{description}</p>
      <Link className="secondary-button" href={href}>
        {action}
        <Icon name="arrow" />
      </Link>
    </div>
  );
}

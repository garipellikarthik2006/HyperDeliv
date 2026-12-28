import { formatStatus, formatService } from "../lib/format.js";

export function StatusBadge({ status }) {
  return <span className={`badge badge-${status}`}>{formatStatus(status)}</span>;
}

export function ServiceBadge({ serviceType }) {
  return <span className={`badge badge-${serviceType}`}>{formatService(serviceType)}</span>;
}

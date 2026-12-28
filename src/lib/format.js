export function formatCurrency(amount) {
  const num = Number(amount || 0);
  return `₹${num.toLocaleString("en-IN", { minimumFractionDigits: num % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
}

export function formatDateTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatStatus(status) {
  if (!status) return "Unknown";
  return status.replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function formatRole(role) {
  const map = {
    customer: "Customer",
    food_vendor: "Food Kitchen",
    print_vendor: "Print Shop",
    agent: "Delivery Agent",
    admin: "Administrator",
  };
  return map[role] || role;
}

export function formatService(serviceType) {
  const map = {
    food: "Food Delivery",
    print: "Document Printing",
    courier: "Courier Parcel",
  };
  return map[serviceType] || serviceType;
}

export function getHomeRouteForRole(role) {
  switch (role) {
    case "food_vendor":
    case "print_vendor":
      return "/vendor";
    case "agent":
      return "/agent";
    case "admin":
      return "/admin";
    default:
      return "/dashboard";
  }
}

export function formatFileSize(bytes) {
  const b = Number(bytes || 0);
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

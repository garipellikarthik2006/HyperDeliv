import kitchenThali from "../assets/kitchen-thali.jpg";
import kitchenBiryani from "../assets/kitchen-biryani.jpg";
import serviceCourier from "../assets/service-courier.jpg";
import servicePrint from "../assets/service-print.jpg";
import heroDelivery from "../assets/hero-delivery.svg.png";
import { apiUrl } from "./api.js";

export const MEDIA = {
  kitchenThali,
  kitchenBiryani,
  serviceCourier,
  servicePrint,
  heroDelivery,
};

function resolveUploadedUrl(url) {
  if (!url) return "";
  if (/^https?:\/\//i.test(url) || url.startsWith("data:")) return url;
  if (url.startsWith("/api/")) return apiUrl(url.replace(/^\/api/, ""));
  return url;
}

export function getKitchenImage(kitchenName = "", index = 0) {
  const lower = String(kitchenName).toLowerCase();
  if (lower.includes("spice") || lower.includes("biryani")) return kitchenBiryani;
  if (lower.includes("amma") || lower.includes("thali")) return kitchenThali;
  return index % 2 === 0 ? kitchenThali : kitchenBiryani;
}

export function getDishImage(dish = {}) {
  if (dish?.imageUrl) {
    return resolveUploadedUrl(dish.imageUrl);
  }
  const name = String(dish.name || "").toLowerCase();
  const isNonVegHint =
    dish.isVeg === false ||
    /\b(chicken|mutton|egg|fish|prawn|beef|lamb|biryani|meat)\b/.test(name);
  return isNonVegHint ? kitchenBiryani : kitchenThali;
}

export function getServiceImage(serviceType) {
  if (serviceType === "courier") return serviceCourier;
  if (serviceType === "print") return servicePrint;
  return kitchenThali;
}

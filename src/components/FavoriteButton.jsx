import { Heart } from "lucide-react";
import { useFavorites } from "../context/FavoritesContext.jsx";

export default function FavoriteButton({
  entityType,
  entityId,
  label = "item",
  floating = false,
  className = "",
}) {
  const { isFavorited, toggleFavorite } = useFavorites();
  const active = isFavorited(entityType, entityId);

  return (
    <button
      type="button"
      className={`fav-btn ${floating ? "fav-floating" : ""} ${active ? "active" : ""} ${className}`}
      aria-label={active ? `Remove ${label} from wishlist` : `Save ${label} to wishlist`}
      title={active ? "Remove from Wishlist" : "Save to Wishlist"}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        toggleFavorite(entityType, entityId, label);
      }}
    >
      <Heart size={floating ? 15 : 16} fill={active ? "currentColor" : "none"} />
    </button>
  );
}

import { Link } from "react-router-dom";
import HyperDelivLogo from "./HyperDelivLogo.jsx";

export default function Footer() {
  return (
    <footer className="mp-footer">
      <div className="mp-footer-inner">
        <div className="stack-sm">
          <HyperDelivLogo size={34} light fontSize="1.22rem" />
          <p className="text-sm" style={{ color: "#94a3b8", maxWidth: 300 }}>
            Fresh home-cooked meals, hyperlocal parcel delivery, and doorstep document printing — all from one trusted neighborhood platform.
          </p>
        </div>

        <div>
          <h4>Services</h4>
          <Link to="/food">Home-Cooked Food</Link>
          <Link to="/courier">Local Courier &amp; Parcels</Link>
          <Link to="/print">Online Document Printing</Link>
        </div>

        <div>
          <h4>Partner With Us</h4>
          <Link to="/register?role=food_vendor">List Your Kitchen</Link>
          <Link to="/register?role=print_vendor">Register Print Shop</Link>
          <Link to="/register?role=agent">Become Delivery Agent</Link>
        </div>

        <div>
          <h4>Legal &amp; Support</h4>
          <Link to="/support">Help Center &amp; Tickets</Link>
          <Link to="/terms">Terms of Service</Link>
          <Link to="/privacy">Privacy Policy</Link>
          <Link to="/refund-policy">Refund Policy</Link>
        </div>

        <div>
          <h4>Account</h4>
          <Link to="/login">Sign In</Link>
          <Link to="/orders">My Orders</Link>
          <Link to="/wallet">Wallet &amp; Billing</Link>
          <Link to="/account/security">Security &amp; 2FA</Link>
        </div>
      </div>
      <div className="mp-footer-bottom">
        © {new Date().getFullYear()} HyperDeliv — All-in-One Smart Delivery Platform
      </div>
    </footer>
  );
}

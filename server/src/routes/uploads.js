import { Router } from "express";
import multer from "multer";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { v2 as cloudinary } from "cloudinary";
import { query } from "../db.js";
import { asyncHandler, requireAuth } from "../middleware/auth.js";
import { authLimiter } from "../middleware/rateLimit.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const UPLOADS_DIR = path.resolve(__dirname, "../../", process.env.UPLOAD_DIR || "uploads");
export const MENU_UPLOADS_DIR = path.join(UPLOADS_DIR, "menu");
export const REVIEW_UPLOADS_DIR = path.join(UPLOADS_DIR, "reviews");
export const PROOF_UPLOADS_DIR = path.join(UPLOADS_DIR, "proofs");
export const VENDOR_UPLOADS_DIR = path.join(UPLOADS_DIR, "vendors");
fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(MENU_UPLOADS_DIR, { recursive: true });
fs.mkdirSync(REVIEW_UPLOADS_DIR, { recursive: true });
fs.mkdirSync(PROOF_UPLOADS_DIR, { recursive: true });
fs.mkdirSync(VENDOR_UPLOADS_DIR, { recursive: true });

const hasCloudinary =
  Boolean(process.env.CLOUDINARY_URL) ||
  Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
      process.env.CLOUDINARY_API_KEY &&
      process.env.CLOUDINARY_API_SECRET
  );

if (hasCloudinary) {
  if (process.env.CLOUDINARY_URL) {
    cloudinary.config({ secure: true });
  } else {
    cloudinary.config({
      cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
      api_key: process.env.CLOUDINARY_API_KEY,
      api_secret: process.env.CLOUDINARY_API_SECRET,
      secure: true,
    });
  }
}

const ALLOWED_EXTENSIONS = new Set([".pdf", ".doc", ".docx", ".png", ".jpg", ".jpeg", ".txt"]);
const ALLOWED_IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp"]);
const IMAGE_MIME_MAP = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : ".bin";
    cb(null, `${Date.now()}-${crypto.randomBytes(6).toString("hex")}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      return cb(new Error("Only PDF, DOC, DOCX, PNG, JPG, and TXT files are allowed"));
    }
    cb(null, true);
  },
});

const imageStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, MENU_UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    const safeExt = ALLOWED_IMAGE_EXTENSIONS.has(ext) ? ext : ".jpg";
    cb(null, `dish-${Date.now()}-${crypto.randomBytes(6).toString("hex")}${safeExt}`);
  },
});

const imageUpload = multer({
  storage: imageStorage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    const isImageMime = String(file.mimetype || "").startsWith("image/");
    if (!ALLOWED_IMAGE_EXTENSIONS.has(ext) || !isImageMime) {
      return cb(new Error("Only PNG, JPG, JPEG, and WEBP image files (up to 5 MB) are allowed"));
    }
    cb(null, true);
  },
});

const reviewImageStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, REVIEW_UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    const safeExt = ALLOWED_IMAGE_EXTENSIONS.has(ext) ? ext : ".jpg";
    cb(null, `review-${Date.now()}-${crypto.randomBytes(6).toString("hex")}${safeExt}`);
  },
});

const reviewImageUpload = multer({
  storage: reviewImageStorage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    const isImageMime = String(file.mimetype || "").startsWith("image/");
    if (!ALLOWED_IMAGE_EXTENSIONS.has(ext) || !isImageMime) {
      return cb(new Error("Only PNG, JPG, JPEG, and WEBP image files (up to 5 MB) are allowed"));
    }
    cb(null, true);
  },
});

const proofImageStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, PROOF_UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    const safeExt = ALLOWED_IMAGE_EXTENSIONS.has(ext) ? ext : ".jpg";
    cb(null, `proof-${Date.now()}-${crypto.randomBytes(6).toString("hex")}${safeExt}`);
  },
});

const proofImageUpload = multer({
  storage: proofImageStorage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    const isImageMime = String(file.mimetype || "").startsWith("image/");
    if (!ALLOWED_IMAGE_EXTENSIONS.has(ext) || !isImageMime) {
      return cb(new Error("Only PNG, JPG, JPEG, and WEBP image files (up to 5 MB) are allowed"));
    }
    cb(null, true);
  },
});

const vendorImageStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, VENDOR_UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    const safeExt = ALLOWED_IMAGE_EXTENSIONS.has(ext) ? ext : ".jpg";
    cb(null, `vendor-${Date.now()}-${crypto.randomBytes(6).toString("hex")}${safeExt}`);
  },
});

const vendorImageUpload = multer({
  storage: vendorImageStorage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    const isImageMime = String(file.mimetype || "").startsWith("image/");
    if (!ALLOWED_IMAGE_EXTENSIONS.has(ext) || !isImageMime) {
      return cb(new Error("Only PNG, JPG, JPEG, and WEBP image files (up to 5 MB) are allowed"));
    }
    cb(null, true);
  },
});

const router = Router();

// Public vendor shop / signature dish photo serving (no auth required for <img> tags)
router.get(
  "/vendors/:filename",
  asyncHandler(async (req, res) => {
    const safeName = path.basename(String(req.params.filename || ""));
    if (!/^vendor-[0-9]+-[a-f0-9]+\.(png|jpg|jpeg|webp)$/i.test(safeName)) {
      return res.status(400).json({ message: "Invalid vendor image path" });
    }
    const filePath = path.resolve(VENDOR_UPLOADS_DIR, safeName);
    if (!filePath.startsWith(VENDOR_UPLOADS_DIR) || !fs.existsSync(filePath)) {
      return res.status(404).json({ message: "Image not found" });
    }
    const ext = path.extname(safeName).toLowerCase();
    res.setHeader("Content-Type", IMAGE_MIME_MAP[ext] || "image/jpeg");
    res.setHeader("Cache-Control", "public, max-age=604800");
    return res.sendFile(filePath);
  })
);

// Public vendor shop photo upload used during vendor registration (rate-limited)
router.post(
  "/vendor-photo",
  authLimiter,
  (req, res, next) => {
    vendorImageUpload.single("file")(req, res, (err) => {
      if (err) {
        return res.status(400).json({ message: err.message || "Invalid image upload" });
      }
      next();
    });
  },
  asyncHandler(async (req, res) => {
    const file = req.file;
    if (!file) {
      return res.status(400).json({ message: "Please select a shop photo to upload" });
    }

    let provider = "local";
    let imageUrl = `/api/uploads/vendors/${file.filename}`;

    if (hasCloudinary) {
      try {
        const result = await cloudinary.uploader.upload(file.path, {
          resource_type: "image",
          folder: "hyperdeliv/vendors",
        });
        provider = "cloudinary";
        imageUrl = result.secure_url;
        fs.unlink(file.path, () => {});
      } catch (err) {
        console.warn("Cloudinary vendor photo upload failed, using local storage:", err.message);
      }
    }

    return res.status(201).json({
      image: {
        url: imageUrl,
        originalName: file.originalname,
        fileSize: file.size,
        provider,
      },
    });
  })
);

// Public dish image serving (safe filename validation, no auth required for <img> tags)
router.get(
  "/menu/:filename",
  asyncHandler(async (req, res) => {
    const safeName = path.basename(String(req.params.filename || ""));
    if (!/^dish-[0-9]+-[a-f0-9]+\.(png|jpg|jpeg|webp)$/i.test(safeName)) {
      return res.status(400).json({ message: "Invalid image path" });
    }
    const filePath = path.resolve(MENU_UPLOADS_DIR, safeName);
    if (!filePath.startsWith(MENU_UPLOADS_DIR) || !fs.existsSync(filePath)) {
      return res.status(404).json({ message: "Image not found" });
    }
    const ext = path.extname(safeName).toLowerCase();
    res.setHeader("Content-Type", IMAGE_MIME_MAP[ext] || "image/jpeg");
    res.setHeader("Cache-Control", "public, max-age=604800");
    return res.sendFile(filePath);
  })
);

// Public review image serving (safe filename validation)
router.get(
  "/reviews/:filename",
  asyncHandler(async (req, res) => {
    const safeName = path.basename(String(req.params.filename || ""));
    if (!/^review-[0-9]+-[a-f0-9]+\.(png|jpg|jpeg|webp)$/i.test(safeName)) {
      return res.status(400).json({ message: "Invalid review image path" });
    }
    const filePath = path.resolve(REVIEW_UPLOADS_DIR, safeName);
    if (!filePath.startsWith(REVIEW_UPLOADS_DIR) || !fs.existsSync(filePath)) {
      return res.status(404).json({ message: "Image not found" });
    }
    const ext = path.extname(safeName).toLowerCase();
    res.setHeader("Content-Type", IMAGE_MIME_MAP[ext] || "image/jpeg");
    res.setHeader("Cache-Control", "public, max-age=604800");
    return res.sendFile(filePath);
  })
);

// Public proof image serving (damaged item / rider proof of delivery, safe filename validation)
router.get(
  "/proofs/:filename",
  asyncHandler(async (req, res) => {
    const safeName = path.basename(String(req.params.filename || ""));
    if (!/^proof-[0-9]+-[a-f0-9]+\.(png|jpg|jpeg|webp)$/i.test(safeName)) {
      return res.status(400).json({ message: "Invalid proof image path" });
    }
    const filePath = path.resolve(PROOF_UPLOADS_DIR, safeName);
    if (!filePath.startsWith(PROOF_UPLOADS_DIR) || !fs.existsSync(filePath)) {
      return res.status(404).json({ message: "Image not found" });
    }
    const ext = path.extname(safeName).toLowerCase();
    res.setHeader("Content-Type", IMAGE_MIME_MAP[ext] || "image/jpeg");
    res.setHeader("Cache-Control", "public, max-age=604800");
    return res.sendFile(filePath);
  })
);

router.use(requireAuth);

router.post(
  "/proof-image",
  (req, res, next) => {
    proofImageUpload.single("file")(req, res, (err) => {
      if (err) return res.status(400).json({ message: err.message || "Invalid image upload" });
      next();
    });
  },
  asyncHandler(async (req, res) => {
    const file = req.file;
    if (!file) return res.status(400).json({ message: "Please attach a proof photo" });
    return res.status(201).json({
      image: {
        url: `/api/uploads/proofs/${file.filename}`,
        originalName: file.originalname,
        fileSize: file.size,
      },
    });
  })
);

router.post(
  "/review-image",
  (req, res, next) => {
    reviewImageUpload.single("file")(req, res, (err) => {
      if (err) {
        return res.status(400).json({ message: err.message || "Invalid image upload" });
      }
      next();
    });
  },
  asyncHandler(async (req, res) => {
    const file = req.file;
    if (!file) {
      return res.status(400).json({ message: "Please select a photo to upload" });
    }
    let provider = "local";
    let imageUrl = `/api/uploads/reviews/${file.filename}`;
    if (hasCloudinary) {
      try {
        const result = await cloudinary.uploader.upload(file.path, {
          resource_type: "image",
          folder: "hyperdeliv/reviews",
        });
        provider = "cloudinary";
        imageUrl = result.secure_url;
        fs.unlink(file.path, () => {});
      } catch (err) {
        console.warn("Cloudinary review upload failed, using local storage:", err.message);
      }
    }
    return res.status(201).json({
      image: {
        url: imageUrl,
        originalName: file.originalname,
        fileSize: file.size,
        provider,
      },
    });
  })
);

router.post(
  "/image",
  (req, res, next) => {
    if (!["food_vendor", "admin"].includes(req.user.role)) {
      return res.status(403).json({ message: "Only kitchen vendors can upload menu item images" });
    }
    imageUpload.single("file")(req, res, (err) => {
      if (err) {
        return res.status(400).json({ message: err.message || "Invalid image upload" });
      }
      next();
    });
  },
  asyncHandler(async (req, res) => {
    const file = req.file;
    if (!file) {
      return res.status(400).json({ message: "Please select a dish image to upload" });
    }

    let provider = "local";
    let imageUrl = `/api/uploads/menu/${file.filename}`;

    if (hasCloudinary) {
      try {
        const result = await cloudinary.uploader.upload(file.path, {
          resource_type: "image",
          folder: "hyperdeliv/menu",
        });
        provider = "cloudinary";
        imageUrl = result.secure_url;
        fs.unlink(file.path, () => {});
      } catch (err) {
        console.warn("Cloudinary menu image upload failed, using local storage:", err.message);
      }
    }

    return res.status(201).json({
      image: {
        url: imageUrl,
        originalName: file.originalname,
        fileSize: file.size,
        provider,
      },
    });
  })
);

router.post(
  "/document",
  (req, res, next) => {
    upload.single("file")(req, res, (err) => {
      if (err) {
        return res.status(400).json({ message: err.message || "Invalid file upload" });
      }
      next();
    });
  },
  asyncHandler(async (req, res) => {
    const file = req.file;
    if (!file) {
      return res.status(400).json({ message: "Please attach a document file" });
    }

    let provider = "local";
    let storedUrl = `/api/uploads/file/${file.filename}`;

    if (hasCloudinary) {
      try {
        const result = await cloudinary.uploader.upload(file.path, {
          resource_type: "auto",
          folder: "hyperdeliv",
        });
        provider = "cloudinary";
        storedUrl = result.secure_url;
        fs.unlink(file.path, () => {});
      } catch (err) {
        console.warn("Cloudinary upload failed, falling back to local storage:", err.message);
      }
    }

    const insertResult = await query(
      `INSERT INTO uploads (user_id, original_name, stored_name, mime_type, file_size, url, provider)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        req.user.id,
        file.originalname,
        file.filename,
        file.mimetype || "application/octet-stream",
        file.size,
        storedUrl,
        provider,
      ]
    );

    return res.status(201).json({
      upload: {
        id: insertResult.insertId,
        originalName: file.originalname,
        mimeType: file.mimetype,
        fileSize: file.size,
        provider,
        downloadUrl: `/api/uploads/${insertResult.insertId}/download`,
      },
    });
  })
);

router.get(
  "/:id/download",
  asyncHandler(async (req, res) => {
    const uploadId = Number(req.params.id);
    const rows = await query("SELECT * FROM uploads WHERE id = ? LIMIT 1", [uploadId]);
    if (rows.length === 0) {
      return res.status(404).json({ message: "Document not found" });
    }

    const doc = rows[0];
    let allowed = req.user.role === "admin" || doc.user_id === req.user.id;

    if (!allowed && req.user.role === "print_vendor") {
      const orders = await query(
        "SELECT id FROM orders WHERE upload_id = ? AND vendor_id = ? LIMIT 1",
        [uploadId, req.user.id]
      );
      allowed = orders.length > 0;
    }

    if (!allowed) {
      return res.status(403).json({ message: "You are not authorized to download this document" });
    }

    if (doc.provider === "cloudinary") {
      return res.redirect(doc.url);
    }

    const filePath = path.resolve(UPLOADS_DIR, path.basename(doc.stored_name));
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ message: "Stored file could not be found on server" });
    }

    return res.download(filePath, doc.original_name);
  })
);

export default router;

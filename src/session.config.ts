/**
 * ATTT Session (Phiên không hết hạn):
 * Cookie phiên trước đây (connect.sid) chỉ có maxAge 24 giờ, không có giới hạn
 * thời gian nhàn rỗi (idle timeout) lẫn thời gian tuyệt đối (absolute
 * timeout) ở phía server — kẻ đánh cắp cookie có thể dùng lại phiên hợp lệ
 * vô thời hạn. Module này là nguồn cấu hình duy nhất cho:
 *  - Idle timeout: SESSION_IDLE_MINUTES (mặc định 480 phút = 8 giờ;
 *    hệ thống nội bộ nên để dài hơn mức 30-50 phút ATTT khuyến nghị). Cookie + TTL phía store được "lăn" (rolling) sau
 *    mỗi request; không tương tác quá thời hạn này -> phiên hết hạn.
 *  - Absolute timeout: SESSION_ABSOLUTE_MINUTES (mặc định 1440 phút = 24
 *    giờ). Đo từ thời điểm đăng nhập (session.loginAt), KHÔNG được
 *    kéo dài bởi hoạt động — sau thời hạn này người dùng phải đăng nhập lại
 *    dù vẫn đang tương tác.
 * Cả hai đều được kiểm tra ở phía SERVER (requireAuth + meHandler), không
 * chỉ dựa vào cookie phía client.
 */

/**
 * Tên cookie phiên RIÊNG của ứng dụng (không dùng tên mặc định "connect.sid").
 * Mọi app Express/Node mặc định đặt cookie "connect.sid"; trên cùng tên miền cha
 * (vd *.vtdc.local, cùng host khác cổng — cookie không phân biệt cổng) các app dễ
 * ghi đè/che nhau: trình duyệt gửi 2 cookie cùng tên, server đọc cái đầu tiên (của
 * app khác, sai chữ ký) -> phiên "biến mất" ngẫu nhiên, state SSO không tìm thấy.
 * Khi chạy HTTPS (COOKIE_SECURE=true) dùng tiền tố "__Host-": trình duyệt chỉ
 * chấp nhận cookie Secure, Path=/, KHÔNG có Domain -> tên miền con/app khác không
 * thể đặt đè lên cookie này.
 */
export function sessionCookieName(): string {
  return process.env.COOKIE_SECURE === "true" ? "__Host-backlog.sid" : "backlog.sid";
}

/**
 * Xóa cookie phiên. Cookie "__Host-" bắt buộc Secure + Path=/ cả khi xóa, nếu
 * không trình duyệt bỏ qua lệnh xóa.
 */
export function clearSessionCookie(res: { clearCookie: (name: string, options?: object) => unknown }): void {
  const name = sessionCookieName();
  res.clearCookie(name, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: name.startsWith("__Host-") || process.env.COOKIE_SECURE === "true",
  });
}

/** Số cookie phiên của ứng dụng trong header Cookie (>1 = trùng tên, dấu hiệu xung đột). */
export function countSessionCookies(cookieHeader: string | undefined): number {
  const name = sessionCookieName().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return (cookieHeader ?? "").match(new RegExp(`(?:^|;\\s*)${name}=`, "g"))?.length ?? 0;
}

export function sessionIdleMinutes(): number {
  const raw = Number(process.env.SESSION_IDLE_MINUTES ?? "");
  return Number.isFinite(raw) && raw > 0 ? raw : 480;
}

export function sessionAbsoluteMinutes(): number {
  const raw = Number(process.env.SESSION_ABSOLUTE_MINUTES ?? "");
  return Number.isFinite(raw) && raw > 0 ? raw : 1440;
}

export function sessionIdleMs(): number {
  return sessionIdleMinutes() * 60 * 1000;
}

export function sessionAbsoluteMs(): number {
  return sessionAbsoluteMinutes() * 60 * 1000;
}

/**
 * Kiểm tra phiên đã đăng nhập (có session.user) còn hiệu lực không.
 * Fail-closed: session không có loginAt (dữ liệu cũ/đáng ngờ) coi như hết hạn
 * — người dùng chỉ cần đăng nhập lại một lần sau khi bản fix được triển khai.
 */
export function isSessionExpired(
  session: { loginAt?: number; lastSeen?: number } | undefined | null,
): boolean {
  if (!session || typeof session.loginAt !== "number") return true;
  const now = Date.now();
  // Absolute timeout — tính từ lúc đăng nhập, không bị hoạt động kéo dài.
  if (now - session.loginAt > sessionAbsoluteMs()) return true;
  // Idle timeout — tính từ lần tương tác gần nhất (mặc định bằng loginAt).
  const lastSeen = typeof session.lastSeen === "number" ? session.lastSeen : session.loginAt;
  return now - lastSeen > sessionIdleMs();
}

/** Cập nhật thời điểm tương tác gần nhất (sliding idle window). */
export function touchSession(req: { session?: { user?: unknown; lastSeen?: number } | null }): void {
  if (req.session?.user) {
    req.session.lastSeen = Date.now();
  }
}

const DEV_SESSION_SECRET = "backlog-mng-default-dev-secret-key-32chars";
// Giá trị mẫu trong .env.example — chép nguyên sang .env là coi như chưa đặt.
const EXAMPLE_SESSION_SECRET = "change-me-to-a-random-32-char-secret-string";
const MIN_SESSION_SECRET_LENGTH = 32;

/**
 * Chuỗi ký cookie phiên. Production bắt buộc tự đặt SESSION_SECRET (>= 32 ký
 * tự, khác giá trị mẫu): chuỗi mặc định nằm công khai trong mã nguồn, ai biết
 * nó đều ký được cookie phiên giả. Dev/test được dùng chuỗi mặc định.
 */
export function resolveSessionSecret(): string {
  const secret = (process.env.SESSION_SECRET ?? "").trim();
  if (process.env.NODE_ENV !== "production") return secret || DEV_SESSION_SECRET;
  if (!secret || secret === EXAMPLE_SESSION_SECRET || secret === DEV_SESSION_SECRET) {
    throw new Error(
      "Refusing to start: NODE_ENV=production but SESSION_SECRET is missing or still the example value. " +
        "Set SESSION_SECRET to a random string of at least 32 characters.",
    );
  }
  if (secret.length < MIN_SESSION_SECRET_LENGTH) {
    throw new Error(
      `Refusing to start: SESSION_SECRET must be at least ${MIN_SESSION_SECRET_LENGTH} characters (got ${secret.length}).`,
    );
  }
  return secret;
}

/**
 * Options express-session dùng chung cho app thật (app.ts) và test.
 * rolling: true — mỗi request có phiên hợp lệ đều gia hạn lại cookie maxAge
 * (và TTL phía store) => "nhàn rỗi" quá sessionIdleMs là phiên tự chết,
 * kể cả khi cookie cũ còn nằm trong tay attacker.
 */
export function buildSessionOptions(): {
  name: string;
  resave: boolean;
  saveUninitialized: boolean;
  rolling: boolean;
  cookie: {
    secure: boolean;
    httpOnly: boolean;
    sameSite: "lax";
    maxAge: number;
  };
} {
  return {
    name: sessionCookieName(),
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: {
      secure: process.env.COOKIE_SECURE === "true",
      httpOnly: true,
      sameSite: "lax",
      maxAge: sessionIdleMs(),
    },
  };
}

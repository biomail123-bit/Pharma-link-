import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// Keeps the Supabase session cookie fresh. Authorization itself is enforced by RLS
// and database functions; this only redirects signed-out users away from private areas.
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const sb = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (list) => {
          list.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );
  const { data } = await sb.auth.getUser();
  const path = request.nextUrl.pathname;
  const isPharmacyPrivate = path.startsWith("/pharmacy") && !["/pharmacy/login", "/pharmacy/register"].includes(path);
  const isAdminPrivate = path.startsWith("/admin") && path !== "/admin/login";
  if (!data.user && (isPharmacyPrivate || isAdminPrivate)) {
    const url = request.nextUrl.clone();
    url.pathname = isAdminPrivate ? "/admin/login" : "/pharmacy/login";
    url.searchParams.set("next", path);
    return NextResponse.redirect(url);
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|icons|sw.js|manifest.webmanifest|favicon.ico).*)"],
};

// ============================================================
//  Imire Rainfall — settings
//  This is the only file you need to edit when setting up.
// ============================================================

// 1. Paste the values Firebase gives you (Project settings → Your apps → SDK setup and configuration → Config).
//    Keep the quotation marks. These values are not secret — your data is protected by the Firestore rules.
export const firebaseConfig = {
  apiKey: "AIzaSyAOaTvuR38-noudCp6JSx-b_r77Jl6gfgw",
  authDomain: "imire-rainfall.firebaseapp.com",
  projectId: "imire-rainfall",
  storageBucket: "imire-rainfall.firebasestorage.app",
  messagingSenderId: "190703448797",
  appId: "1:190703448797:web:6e35e545d4ee38cb256134"
};

// 2. The email address(es) of the app administrator(s). Use the same address(es) in firestore.rules.
export const ADMIN_EMAILS = ["circleorgzim@gmail.com"];

// 3. Where the map opens before anything else is placed (the Imire entrance) and how far zoomed in.
export const MAP_CENTRE = [-18.4645, 31.5174];
export const MAP_ZOOM = 13;

// 4. The Imire Conservancy map image (in this folder). An admin lines it up from inside the app:
//    Map tab → "Line up the Imire map". Nothing to fill in here.
//    Left empty on purpose: the map shows rhino bomas and watchtowers, so it must not go on the public website.
export const MAP_IMAGE = "";

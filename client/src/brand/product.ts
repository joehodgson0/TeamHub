export const isTidiBrand = import.meta.env.VITE_BRAND === "tidi";

export const productName = isTidiBrand ? "TiDI Sports Academy" : "TeamHub";
export const productShortName = isTidiBrand ? "TiDI" : "TeamHub";

export const authShellClass = isTidiBrand
  ? "flex items-center justify-center px-4 py-8"
  : "min-h-screen bg-gradient-to-br from-primary/10 to-secondary/10 flex items-center justify-center p-4";

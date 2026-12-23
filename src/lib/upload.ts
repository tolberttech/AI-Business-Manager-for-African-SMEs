/** Vercel refuses requests over 4.5 MB, so files stay safely below that. Checked in the browser and on the server. */
export const MAX_UPLOAD = 4 * 1024 * 1024;
export const TOO_BIG = "Files must be smaller than 4 MB. Try a smaller photo.";

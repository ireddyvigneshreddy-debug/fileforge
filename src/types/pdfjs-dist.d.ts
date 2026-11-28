declare module 'pdfjs-dist/build/pdf.mjs' {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export const GlobalWorkerOptions: any;
  export const version: string;
  export const OPS: Record<string, number>;
  export const PasswordResponses: { NEED_PASSWORD: number; INCORRECT_PASSWORD: number };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export function getDocument(src: any): any;
}

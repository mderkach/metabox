declare module 'jsdom' {
  export interface JSDOMElement {
    id: string;
    innerHTML: string;
    value?: string;
    click: () => void;
    focus: () => void;
    querySelector: (selector: string) => JSDOMElement | null;
  }

  export interface JSDOMDocument {
    body: JSDOMElement;
    getElementById: (id: string) => JSDOMElement | null;
    querySelector: (selector: string) => JSDOMElement | null;
  }

  export interface JSDOMWindow {
    document: JSDOMDocument;
    HTMLElement: unknown;
    HTMLInputElement: unknown;
    MutationObserver: unknown;
    close: () => void;
  }

  export class JSDOM {
    readonly window: JSDOMWindow;
    constructor(html?: string, options?: { url?: string });
  }
}

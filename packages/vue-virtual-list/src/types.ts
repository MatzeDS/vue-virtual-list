export type ScrollState = { start: number; end: number };

export type ScrollDirection = "vertical" | "horizontal";

export type Size = { width: number; height: number };

export type CrossAxisSize = "fill" | "max-content";

export type PendingSize = {
  key: string;
  width: number;
  height: number;
};

export type ItemView<Item> = {
  id: number;
  index: number;
  item: Item;
  key: string;
  type: string;
  used: boolean;
  offset: number;
};

export type ItemStyle = {
  visibility: "visible" | "hidden";
  transform: string;
  height?: string;
  width?: string;
  pointerEvents?: string;
};

export type ItemWrapperStyle = {
  height?: string;
  width?: string;
  minHeight?: string;
  minWidth?: string;
};

export type ItemViewSlotProps<Item> = {
  item: Item;
  index: number;
  active: boolean;
};

export type ResizeFn = (key: string, width: number, height: number) => void;

export type ResizeCallback = (width: number, height: number) => void;

export type ResizeController = {
  observeSize: (element: HTMLElement, resize: ResizeCallback) => void;
  unobserveSize: (element: HTMLElement) => void;
  resize: ResizeFn;
};

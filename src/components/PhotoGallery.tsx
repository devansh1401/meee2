// Ties the WebGL carousel to the full-frame viewer: the carousel reports which
// image was tapped (drags are ignored), this holds which one is open.
import { useCallback, useState } from "react";
import { CircularGallery } from "./CircularGallery";
import Lightbox, { type Photo } from "./Lightbox";

export default function PhotoGallery({ items }: { items: Photo[] }) {
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const close = useCallback(() => setOpenIndex(null), []);

  return (
    <>
      <CircularGallery
        items={items}
        bend={3}
        borderRadius={0.05}
        scrollEase={0.05}
        onItemClick={setOpenIndex}
      />
      <Lightbox
        photos={items}
        index={openIndex}
        onClose={close}
        onNavigate={setOpenIndex}
      />
    </>
  );
}

"use client";

import { useEffect, useRef } from "react";
import { motion, useReducedMotion } from "motion/react";
import { Video } from "lucide-react";

/** A centered camera stage. Its in-flow box reserves room for both captions. */
export function CameraPiP({ stream }: { stream: MediaStream | null }) {
  const reduce = useReducedMotion();
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => { if (video.current) video.current.srcObject = stream; }, [stream]);
  return (
    <div className="flex min-h-0 w-full flex-1 items-center justify-center px-6 pt-3" style={{ maxHeight: "66.666cqh" }}>
      <motion.div initial={reduce ? false : { opacity: 0, scale: 0.965, y: 6 }}
        animate={{ opacity: 1, scale: 1, y: 0 }} transition={{ duration: 0.38, ease: [0.2, 0.75, 0.25, 1] }}
        className="flex h-full min-h-0 w-full items-center justify-center">
        {stream
          ? <video ref={video} autoPlay muted playsInline className="block h-auto max-h-full w-auto max-w-full rounded-[1.35rem] bg-black object-contain shadow-[0_12px_34px_-10px_rgba(0,0,0,0.42)] ring-1 ring-foreground/15" />
          : <div className="grid h-full w-full place-items-center text-muted-foreground"><Video className="size-6" /></div>}
      </motion.div>
    </div>
  );
}

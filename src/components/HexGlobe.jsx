import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { startHexGlobe } from './hexGlobeGL.js';

/** The Explore globe as a React component: a canvas that fills its box, driven through its ref (see hexGlobeGL.js). */
const HexGlobe = forwardRef(function HexGlobe(_props, ref) {
  const canvasRef = useRef(null);
  const ctrlRef = useRef(null);
  const pendingRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctrl = startHexGlobe(canvas);
    ctrlRef.current = ctrl;
    if (pendingRef.current) {
      ctrl.set(pendingRef.current);
      pendingRef.current = null;
    }
    return () => {
      ctrl.stop();
      ctrlRef.current = null;
    };
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      set(values) {
        if (ctrlRef.current) ctrlRef.current.set(values);
        else pendingRef.current = { ...(pendingRef.current ?? {}), ...values };
      },
      pick(x, y) {
        return ctrlRef.current ? ctrlRef.current.pick(x, y) : null;
      },
      /** True when drawing is expensive or motion is unwanted: the page should jump instead of gliding. */
      isStill() {
        return ctrlRef.current ? ctrlRef.current.still : true;
      },
    }),
    [],
  );

  return <canvas ref={canvasRef} className="sphere hex-globe-canvas" />;
});

export default HexGlobe;

import { useEffect, useImperativeHandle, useRef } from 'react';
import { start } from './sphereGL.js';

/**
 * The blue sphere as a React component. It fills its box; where the sphere
 * sits inside it is set through the ref, not through props, so moving it
 * every frame never re-renders React:
 *
 *   const sphere = useRef();
 *   <Sphere ref={sphere} className="..." />
 *   sphere.current.set({ x, y, r, clip, alpha, dim });
 */
export default function Sphere({ ref, className = '' }) {
  const canvas = useRef(null);
  const engine = useRef(null);

  useImperativeHandle(ref, () => ({
    set: (values) => engine.current?.set(values),
  }));

  useEffect(() => {
    engine.current = start(canvas.current);
    // Without a graphics card every animated frame is drawn by the processor.
    // The styles drop endless decoration under this class (see .no-gpu in styles/home.css).
    document.documentElement.classList.toggle('no-gpu', engine.current.software);
    return () => {
      engine.current?.stop();
      engine.current = null;
    };
  }, []);

  return <canvas ref={canvas} className={`sphere ${className}`} aria-hidden="true" />;
}

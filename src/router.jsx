/**
 * <Link>: an ordinary link that changes the route without reloading the page.
 * The route itself (where it is kept, navigate(), useRoute()) lives in route.js.
 */
import { navigate } from './route.js';

/** A link that changes the route without reloading the page. */
export function Link({ to, onClick, children, ...rest }) {
  return (
    <a
      href={`#/${to}`}
      onClick={(event) => {
        onClick?.(event);
        if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.button) return;
        event.preventDefault();
        navigate(to);
      }}
      {...rest}
    >
      {children}
    </a>
  );
}

/** The mark that stands for the AI tutor, wherever it can be asked something. */
export default function Spark({ className = '' }) {
  return (
    <svg className={`spark ${className}`} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M8 0.8 9.7 6.3 15.2 8 9.7 9.7 8 15.2 6.3 9.7 0.8 8 6.3 6.3Z" />
    </svg>
  );
}

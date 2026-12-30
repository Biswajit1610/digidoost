interface BrandLogoProps {
  /**
   * - `full`: Day/Night full stacked logo ("DigiDoost" + tagline). Automatically switches via CSS `dark:` with zero flicker.
   * - `icon`: Icon-only Web App mark (transparent PNG, no text). Ideal for compact headers & mobile UI.
   * - `app-badge`: Icon-only Web App mark inside a crisp white rounded app tile (mirrors the mobile home screen icon).
   */
  variant?: 'full' | 'icon' | 'app-badge';
  alt?: string;
  className?: string;
}

export function BrandLogo({ variant = 'full', alt = 'DigiDoost', className = '' }: BrandLogoProps) {
  if (variant === 'icon') {
    return (
      <img
        src="/icons/app-icon.png"
        alt={alt}
        draggable={false}
        className={`select-none object-contain ${className}`}
      />
    );
  }

  if (variant === 'app-badge') {
    return (
      <span
        className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white p-1 shadow-sm ring-1 ring-slate-200/80 dark:ring-white/15 ${className}`}
      >
        <img
          src="/icons/app-icon.png"
          alt={alt}
          draggable={false}
          className="h-full w-full select-none object-contain"
        />
      </span>
    );
  }

  return (
    <>
      <img
        src="/icons/logo-light.png"
        alt={alt}
        draggable={false}
        className={`block select-none object-contain dark:hidden ${className}`}
      />
      <img
        src="/icons/logo-dark.png"
        alt={alt}
        draggable={false}
        className={`hidden select-none object-contain dark:block ${className}`}
      />
    </>
  );
}

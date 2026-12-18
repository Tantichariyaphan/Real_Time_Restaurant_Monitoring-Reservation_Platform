import React from 'react';

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'outline' | 'ghost';
type ButtonSize = 'icon' | 'sm' | 'default' | 'md' | 'lg';

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
};

export const buttonVariants = ({ variant = 'primary', size = 'default' }: { variant?: ButtonVariant; size?: ButtonSize } = {}) => {
  const variants = {
    primary: "bg-[#123524] text-white hover:bg-[#1b5137] active:bg-[#0e2a1c] shadow-[0_8px_18px_rgba(18,53,36,.18)]",
    secondary: "bg-[#eef2ee] text-[#173b27] hover:bg-[#e3ebe4] active:bg-[#d8e5da]",
    danger: "bg-red-600 text-white hover:bg-red-700 active:bg-red-800 shadow-[0_8px_18px_rgba(220,38,38,.16)]",
    outline: "border border-gray-200 bg-white text-gray-700 hover:border-[#123524]/40 hover:bg-[#f4f8f4] hover:text-[#123524]",
    ghost: "text-gray-600 hover:bg-gray-100",
  };
  const sizeClasses = {
    icon: 'p-2.5 w-10 h-10',
    sm: 'px-4 py-2.5 text-sm',
    default: 'px-6 py-3.5',
    md: 'px-5 py-3',
    lg: 'px-7 py-4 text-base',
  };
  return `${variants[variant]} ${sizeClasses[size]}`;
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className = '',
      variant = 'primary',
      size = 'default',
      fullWidth = false,
      children,
      ...props
    },
    ref,
  ) => {
    const baseClasses = "rounded-xl font-bold transition-all duration-150 flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#123524]/15";
    const sizeClasses = {
      icon: 'p-2.5 w-10 h-10',
      sm: 'px-4 py-2.5 text-sm',
      default: 'px-6 py-3.5',
      md: 'px-5 py-3',
      lg: 'px-7 py-4 text-base',
    };
    const variants = {
      primary: "bg-[#123524] text-white hover:bg-[#1b5137] active:bg-[#0e2a1c] shadow-[0_8px_18px_rgba(18,53,36,.18)]",
      secondary: "bg-[#eef2ee] text-[#173b27] hover:bg-[#e3ebe4] active:bg-[#d8e5da]",
      danger: "bg-red-600 text-white hover:bg-red-700 active:bg-red-800 shadow-[0_8px_18px_rgba(220,38,38,.16)]",
      outline: "border border-gray-200 bg-white text-gray-700 hover:border-[#123524]/40 hover:bg-[#f4f8f4] hover:text-[#123524]",
      ghost: "text-gray-600 hover:bg-gray-100",
    };

    const classes = `${baseClasses} ${variants[variant]} ${sizeClasses[size]} ${fullWidth ? 'w-full' : ''} ${className}`;

    return (
      <button ref={ref} className={classes} {...props}>
        {children}
      </button>
    );
  },
);

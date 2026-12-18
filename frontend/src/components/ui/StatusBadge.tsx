import React from 'react';

type Status = 'available' | 'busy' | 'full' | 'low' | 'medium' | 'high' | 'occupied' | 'reserved' | 'pending' | 'confirmed' | 'completed' | 'cancelled' | 'unavailable';

interface StatusBadgeProps {
  status: Status;
  text?: string;
  size?: 'sm' | 'md' | 'lg';
  showDot?: boolean;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ status, text, size = 'sm', showDot = true }) => {
  const getColors = () => {
    switch (status) {
      case 'available':
      case 'low':
      case 'completed':
        return { bg: 'bg-emerald-50 border border-emerald-100', text: 'text-emerald-800', dot: 'bg-emerald-500' };
      case 'busy':
      case 'medium':
      case 'reserved':
      case 'pending':
        return { bg: 'bg-amber-50 border border-amber-100', text: 'text-amber-800', dot: 'bg-amber-500' };
      case 'full':
      case 'high':
      case 'occupied':
      case 'cancelled':
        return { bg: 'bg-red-50 border border-red-100', text: 'text-red-800', dot: 'bg-red-500' };
      case 'confirmed':
        return { bg: 'bg-sky-50 border border-sky-100', text: 'text-sky-800', dot: 'bg-sky-500' };
      default:
        return { bg: 'bg-gray-100 border border-gray-200', text: 'text-gray-700', dot: 'bg-gray-500' };
    }
  };

  const colors = getColors();

  const sizes = {
    sm: 'px-2 py-1 text-[10px]',
    md: 'px-3 py-1.5 text-xs',
    lg: 'px-4 py-2 text-sm',
  };

  const dotSizes = {
    sm: 'w-1.5 h-1.5',
    md: 'w-2 h-2',
    lg: 'w-2.5 h-2.5',
  };

  const label = text || status.charAt(0).toUpperCase() + status.slice(1);

  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full font-semibold ${colors.bg} ${colors.text} ${sizes[size]}`}>
      {showDot && <span className={`rounded-full ${colors.dot} ${dotSizes[size]}`} />}
      {label}
    </span>
  );
};

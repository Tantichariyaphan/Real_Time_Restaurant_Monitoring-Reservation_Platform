import React from 'react';
import { motion } from "framer-motion";

interface TableElementProps {
  id: string;
  seats: number;
  status: 'available' | 'occupied' | 'reserved';
  onClick?: () => void;
  selected?: boolean;
  size?: number;
}

export const TableElement: React.FC<TableElementProps> = ({ id, seats, status, onClick, selected, size = 48 }) => {
  const getStatusStyle = () => {
    if (selected) {
      return 'bg-[#123524] border-[#123524] text-white shadow-[0_8px_18px_rgba(18,53,36,0.28)] ring-2 ring-offset-2 ring-[#123524]';
    }
    switch (status) {
      case 'available': return 'bg-white border-emerald-500 text-emerald-800 hover:bg-emerald-50 shadow-[0_3px_10px_rgba(16,185,129,0.13)]';
      case 'occupied': return 'bg-red-50 border-red-500 text-red-800 shadow-[0_3px_10px_rgba(239,68,68,0.1)] opacity-80 cursor-not-allowed';
      case 'reserved': return 'bg-amber-50 border-amber-500 text-amber-800 shadow-[0_3px_10px_rgba(245,158,11,0.1)] opacity-90 cursor-not-allowed';
      default: return 'bg-white border-gray-300 text-gray-700';
    }
  };

  const styleClasses = getStatusStyle();

  return (
    <motion.button
      whileHover={status === 'available' && !selected ? { scale: 1.05, y: -2 } : {}}
      whileTap={status === 'available' ? { scale: 0.95 } : {}}
      onClick={status === 'available' ? onClick : undefined}
      disabled={status !== 'available'}
      aria-label={`${id}: ${status}, ${seats} seats${selected ? ', selected' : ''}`}
      aria-pressed={selected}
      className={`relative rounded-xl border-2 flex flex-col items-center justify-center font-bold ${styleClasses} transition-all duration-200 focus-visible:outline-none`}
      style={{ width: size, height: size }}
    >
      <span className="text-[11px] mb-0.5 tracking-wide">{id}</span>
      <div className="flex gap-1 flex-wrap justify-center px-1">
        {[...Array(seats)].map((_, i) => (
          <div key={i} className={`w-1.5 h-1.5 rounded-full ${selected ? 'bg-white/80' : 'bg-current opacity-60'}`} />
        ))}
      </div>
    </motion.button>
  );
};

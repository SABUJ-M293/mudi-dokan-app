import React from 'react';
import { APP_VERSION, COPYRIGHT_YEAR } from '../version';

interface Props {
  className?: string;
}

export const AppFooter: React.FC<Props> = ({ className = '' }) => {
  return (
    <footer
      className={`w-full py-3 px-5 sm:px-8 border-t border-slate-200 bg-white text-xs text-slate-600 flex flex-col sm:flex-row items-center justify-between gap-1.5 ${className}`}
    >
      <div>
        App Developed by <span className="font-bold text-slate-800">SABUJ MAHMUD</span>
      </div>
      <div className="flex items-center gap-2 text-slate-600 font-medium tabular-nums sm:ml-auto">
        <span>All Copyright &copy; {COPYRIGHT_YEAR}</span>
        <span className="text-slate-300">|</span>
        <span className="font-bold text-emerald-700">Version {APP_VERSION}</span>
      </div>
    </footer>
  );
};

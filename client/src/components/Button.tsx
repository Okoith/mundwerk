import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Link } from 'react-router';

const looks = {
  primary: 'bg-kuerbis font-extrabold text-espresso',
  secondary: 'border-[1.5px] border-oliv bg-creme font-bold text-oliv',
  danger: 'border-[1.5px] border-rot bg-creme font-bold text-rot',
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  look?: keyof typeof looks;
}

export function Button({ look = 'primary', type = 'button', className = '', ...props }: ButtonProps) {
  return (
    <button
      type={type}
      className={`min-h-13 w-full cursor-pointer rounded-knopf px-4 py-2 disabled:cursor-default disabled:opacity-60 ${looks[look]} ${className}`}
      {...props}
    />
  );
}

export function ButtonLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className={`flex min-h-13 items-center justify-center rounded-knopf px-4 py-2 text-center ${looks.primary}`}>
      {children}
    </Link>
  );
}

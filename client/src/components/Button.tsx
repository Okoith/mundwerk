import type { ButtonHTMLAttributes } from 'react';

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

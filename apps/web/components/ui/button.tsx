import type {ComponentProps} from 'react';
import {cn} from '@/lib/utils';
export function Button({className,...props}:ComponentProps<'button'>){
 return <button className={cn('rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:opacity-50',className)} {...props}/>;
}

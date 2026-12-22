"use client";
import { ThemeProvider as P } from "next-themes";
export const ThemeProvider = ({ children }: { children: React.ReactNode }) => <P attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>{children}</P>;

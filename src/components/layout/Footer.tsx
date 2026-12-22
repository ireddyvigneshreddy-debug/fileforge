'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { ShieldCheck, Mail, Bug, Copy, Check, MessageSquare } from 'lucide-react';
import { BrandLogo } from '@/components/common/BrandLogo';
import { CrosshairCorners } from '@/components/studio/EditorialPrimitives';
import { TOOLS } from '@/lib/tools-registry';

const DEVELOPER_EMAIL = 'ireddyvigneshreddy@gmail.com';

export const Footer: React.FC = () => {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(DEVELOPER_EMAIL);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <footer className="relative border-t border-[#f3f2ee]/10 bg-[#060609]/60 backdrop-blur-xl py-12 mt-20 text-xs text-[#9395a0]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        {/* Developer Feedback & Issue Reporting Strip */}
        <div className="relative p-5 sm:p-6 rounded-3xl studio-glass flex flex-col md:flex-row items-start md:items-center justify-between gap-5">
          <CrosshairCorners />
          <div className="flex items-start sm:items-center gap-3.5 relative z-10">
            <div className="w-10 h-10 rounded-2xl bg-[#f3f2ee]/[0.06] border border-[#f3f2ee]/12 text-[#7dd3fc] flex items-center justify-center shrink-0">
              <Bug className="w-4 h-4" />
            </div>
            <div>
              <p className="font-semibold text-[#f3f2ee] text-sm flex items-center gap-2">
                <span>Encountered an edge case or want a tool refined?</span>
                <span className="hidden sm:inline-block px-2.5 py-0.5 rounded-[100px] bg-[#f3f2ee]/[0.06] border border-[#f3f2ee]/12 text-[#7dd3fc] text-[10px] font-mono-studio uppercase tracking-wider">
                  Direct Channel
                </span>
              </p>
              <p className="text-xs text-[#9395a0] mt-0.5">
                Send bug reports, compression feedback, or format requests straight to the maintainer:
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0 w-full md:w-auto relative z-10">
            <div className="flex items-center gap-2 px-3.5 py-2 rounded-[100px] bg-[#060609]/80 border border-[#f3f2ee]/12 text-xs">
              <Mail className="w-3.5 h-3.5 text-[#7dd3fc]" />
              <a
                href={`mailto:${DEVELOPER_EMAIL}`}
                className="font-mono-studio text-[#f3f2ee] hover:text-[#7dd3fc] transition font-medium select-all"
              >
                {DEVELOPER_EMAIL}
              </a>
              <button
                type="button"
                onClick={handleCopy}
                className="p-1 rounded-full hover:bg-[#f3f2ee]/10 text-[#9395a0] hover:text-[#f3f2ee] transition cursor-pointer"
                title="Copy email"
              >
                {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
              </button>
            </div>

            <a
              href={`mailto:${DEVELOPER_EMAIL}?subject=${encodeURIComponent(
                '[FileForge Bug Report / Fix Request]'
              )}&body=${encodeURIComponent(
                'Hi Vignesh,\n\nI want to report an issue / request a fix:\n\nTool / Page:\nIssue description:\n'
              )}`}
              className="px-4 py-2 rounded-[100px] bg-[#f3f2ee] hover:bg-[#7dd3fc] text-[#060609] font-semibold text-xs flex items-center gap-1.5 transition-colors duration-300"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Email Report</span>
            </a>
          </div>
        </div>

        {/* Main Footer Links & Telemetry */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-2 border-t border-[#f3f2ee]/10">
          <div className="flex items-center gap-2.5 text-[#9395a0]">
            <BrandLogo size={22} glow={false} />
            <span className="font-display font-semibold text-[#f3f2ee]">FileForge Studio</span>
            <span className="font-mono-studio text-[11px]">&mdash; {TOOLS.length} Client-Side Tools</span>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-1.5 text-[#d8d7d0]">
            {[
              { id: 'ai', label: 'AI & OCR' },
              { id: 'pdf', label: 'PDF' },
              { id: 'image', label: 'Image' },
              { id: 'document', label: 'Office' },
              { id: 'utility', label: 'Security' },
            ].map((item) => (
              <Link
                key={item.id}
                href={`/#${item.id}`}
                onClick={() => window.dispatchEvent(new CustomEvent('fileforge:category', { detail: item.id }))}
                className="px-3 py-1 rounded-[100px] hover:bg-[#f3f2ee] hover:text-[#060609] transition-colors duration-200"
              >
                {item.label}
              </Link>
            ))}
          </div>

          <div className="flex items-center gap-1.5 text-emerald-400 font-mono-studio text-[11px]">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>ZERO UPLOADS • 100% PRIVATE</span>
          </div>
        </div>
      </div>
    </footer>
  );
};

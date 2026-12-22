import React from 'react';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import type { Metadata } from 'next';
import { TOOLS, getToolBySlug } from '@/lib/tools-registry';
import { Navbar } from '@/components/layout/Navbar';
import { Footer } from '@/components/layout/Footer';
import { ToolRunner } from '@/components/tools/ToolRunner';
import { DualPaneWorkspace } from '@/components/workspace/DualPaneWorkspace';
import { FeedbackReportBlock } from '@/components/common/FeedbackReportBlock';
import { ChevronRight, ArrowUpRight } from 'lucide-react';

interface ToolPageProps {
  params: Promise<{ slug: string }>;
}

export async function generateStaticParams() {
  return TOOLS.map((tool) => ({
    slug: tool.slug,
  }));
}

export async function generateMetadata({ params }: ToolPageProps): Promise<Metadata> {
  const { slug } = await params;
  const tool = getToolBySlug(slug);
  if (!tool) return { title: 'Tool Not Found - FileForge' };

  return {
    title: `${tool.name} — FileForge Studio`,
    description: tool.description,
  };
}

export default async function ToolPage({ params }: ToolPageProps) {
  const { slug } = await params;
  const tool = getToolBySlug(slug);

  if (!tool) {
    notFound();
  }

  const relatedTools = TOOLS.filter((t) => t.category === tool.category && t.id !== tool.id).slice(0, 3);

  return (
    <div className="min-h-screen flex flex-col bg-transparent text-[#f3f2ee]">
      <Navbar />

      <div className="flex-1 w-full flex flex-col">
        {/* Editorial Breadcrumb Bar */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 pb-2 w-full">
          <nav className="flex items-center gap-2 text-[11px] font-mono-studio uppercase tracking-wider text-[#9395a0]">
            <Link href="/" className="hover:text-[#f3f2ee] transition">
              Studio
            </Link>
            <ChevronRight className="w-3.5 h-3.5 opacity-50" />
            <Link href={`/#${tool.category}`} className="hover:text-[#f3f2ee] transition">
              {tool.category}
            </Link>
            <ChevronRight className="w-3.5 h-3.5 opacity-50" />
            <span className="text-[#f3f2ee] font-semibold">{tool.name}</span>
          </nav>
        </div>

        {/* Dual-Pane Studio Workspace */}
        <DualPaneWorkspace activeTool={tool}>
          <div className="space-y-10">
            <ToolRunner tool={tool} />

            <FeedbackReportBlock toolName={tool.name} toolSlug={tool.slug} />

            {relatedTools.length > 0 && (
              <section className="space-y-3 pt-6 border-t border-[#f3f2ee]/10">
                <h4 className="font-mono-studio text-[11px] font-semibold text-[#9395a0] uppercase tracking-[0.18em]">
                  More {tool.category} workspaces
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {relatedTools.map((rel) => (
                    <Link
                      key={rel.slug}
                      href={`/tools/${rel.slug}`}
                      className="studio-glass hover:border-[#f3f2ee]/30 p-4 rounded-2xl flex items-center justify-between group text-xs transition"
                    >
                      <span className="font-semibold text-[#d8d7d0] group-hover:text-[#f3f2ee] transition truncate">
                        {rel.name}
                      </span>
                      <ArrowUpRight className="w-4 h-4 text-[#9395a0] group-hover:text-[#7dd3fc] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition shrink-0 ml-2" />
                    </Link>
                  ))}
                </div>
              </section>
            )}
          </div>
        </DualPaneWorkspace>
      </div>

      <Footer />
    </div>
  );
}

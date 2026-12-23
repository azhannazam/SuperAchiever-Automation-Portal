import { useState, useMemo, useEffect, useCallback } from "react";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { motion, AnimatePresence } from "framer-motion";
import { 
  ShieldCheck, TrendingUp, HeartPulse,
  Download, Upload, Trash2, FileText, Presentation, Loader2,
  Sparkles, FolderOpen, Clock, CheckCircle2, X,
  Eye, Grid3x3, LayoutGrid, ChevronRight,
  Zap, Gem, Crown, Star, Heart, Shield,
  Building2, Users, Handshake, Gift
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { formatMytDate } from "@/lib/myTime";
import { parseAssetName } from "@/lib/productAssets";

// ============================================================
// 1. PRODUCT DATA STRUCTURE (Updated with correct products)
// ============================================================

const PRODUCTS = {
  "Investment Link": [
    { 
      id: "eliteplus", 
      name: "ElitePlus Takafulink", 
      icon: <Crown className="text-amber-500" />, 
      description: "Premium investment-linked plan for high-growth potential with comprehensive protection", 
      features: ["Multiple Fund Options", "Free Switching", "Top-up Flexibility", "Death Benefit", "Total Permanent Disability"],
      color: "from-amber-500 to-orange-600",
      badgeColor: "bg-amber-100 text-amber-700"
    },
    { 
      id: "mahabbah", 
      name: "Mahabbah Takafulink", 
      icon: <Heart className="text-rose-500" />, 
      description: "Shariah-compliant investment with love and care for your family's future", 
      features: ["Shariah Compliant", "Competitive Returns", "Low Entry Cost", "Family Protection", "Flexible Contributions"],
      color: "from-rose-500 to-pink-600",
      badgeColor: "bg-rose-100 text-rose-700"
    },
    { 
      id: "hadiyyah", 
      name: "Hadiyyah Takafulink", 
      icon: <Gift className="text-emerald-500" />, 
      description: "Gift of protection and investment for your loved ones", 
      features: ["Gift Coverage", "Investment Growth", "Affordable Premium", "Simple Application", "Quick Approval"],
      color: "from-emerald-500 to-teal-600",
      badgeColor: "bg-emerald-100 text-emerald-700"
    }
  ],
  "Traditional": [
    { 
      id: "prisma", 
      name: "Prisma", 
      icon: <Gem className="text-purple-500" />, 
      description: "Comprehensive term life protection with multi-dimensional benefits", 
      features: ["Death Benefit", "Total Permanent Disability", "Accidental Death", "Flexible Terms", "Renewable Coverage"],
      color: "from-purple-500 to-indigo-600",
      badgeColor: "bg-purple-100 text-purple-700"
    },
    { 
      id: "harmoni", 
      name: "Harmoni", 
      icon: <Users className="text-blue-500" />, 
      description: "Balanced protection for family harmony and financial security", 
      features: ["Family Coverage", "Joint Protection", "Child Benefit", "Affordable Premium", "Simple Claims"],
      color: "from-blue-500 to-cyan-600",
      badgeColor: "bg-blue-100 text-blue-700"
    },
    { 
      id: "karisma", 
      name: "Karisma", 
      icon: <Star className="text-yellow-500" />, 
      description: "Charismatic coverage with premium benefits and exclusive features", 
      features: ["Premium Benefits", "Higher Coverage", "Value-added Services", "Fast Claims", "24/7 Support"],
      color: "from-yellow-500 to-amber-600",
      badgeColor: "bg-yellow-100 text-yellow-700"
    },
    { 
      id: "madani", 
      name: "Madani", 
      icon: <Building2 className="text-teal-500" />, 
      description: "Civilization-inspired plan for community and family well-being", 
      features: ["Community Benefits", "Group Coverage", "Social Protection", "Affordable Rates", "Wide Acceptance"],
      color: "from-teal-500 to-emerald-600",
      badgeColor: "bg-teal-100 text-teal-700"
    },
    { 
      id: "aatifa", 
      name: "Aatifa", 
      icon: <Handshake className="text-indigo-500" />, 
      description: "Compassionate coverage with caring benefits for your loved ones", 
      features: ["Compassionate Benefits", "Caregiver Coverage", "Extended Family", "Flexible Payment", "Easy Renewal"],
      color: "from-indigo-500 to-purple-600",
      badgeColor: "bg-indigo-100 text-indigo-700"
    },
    { 
      id: "aafiahcare", 
      name: "AafiahCare", 
      icon: <HeartPulse className="text-rose-500" />, 
      description: "Comprehensive medical and health coverage for wellness and healing", 
      features: ["Medical Coverage", "Hospitalization", "Surgical Benefits", "Outpatient Care", "Wellness Programs"],
      color: "from-rose-500 to-red-600",
      badgeColor: "bg-rose-100 text-rose-700"
    },
    { 
      id: "eliteedge", 
      name: "ELITE eDGE Takaful", 
      icon: <Zap className="text-orange-500" />, 
      description: "Cutting-edge protection with premium features for elite members", 
      features: ["Premium Coverage", "Elite Benefits", "Priority Service", "Global Protection", "Exclusive Access"],
      color: "from-orange-500 to-red-600",
      badgeColor: "bg-orange-100 text-orange-700"
    },
    { 
      id: "medicedge", 
      name: "MEDIC eDGE Takaful", 
      icon: <Shield className="text-green-500" />, 
      description: "Advanced medical coverage with edge-cutting healthcare benefits", 
      features: ["Advanced Medical", "Specialist Coverage", "International Treatment", "No Co-Insurance", "High Annual Limit"],
      color: "from-green-500 to-emerald-600",
      badgeColor: "bg-green-100 text-green-700"
    }
  ]
};

// Animation variants
const fadeInUp = {
  initial: { opacity: 0, y: 30 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -30 },
  transition: { duration: 0.5, ease: "easeOut" }
};

const staggerContainer = {
  animate: { transition: { staggerChildren: 0.08 } }
};

type Category = "Investment Link" | "Traditional";
type AssetType = "brochure" | "slide";
type Product = (typeof PRODUCTS)[Category][number];

/** A file stored in the product-assets bucket as "<category>/<productId>-<type>.<ext>". */
interface StoredAsset {
  path: string;
  ext: string;
  updatedAt: string | null;
  url: string | null; // signed URL prepared in advance, so tapping opens it synchronously (iOS popup rules)
}

const BUCKET = "product-assets";
const SIGNED_URL_SECONDS = 6 * 60 * 60;
const assetKey = (productId: string, type: AssetType) => `${productId}-${type}`;

export default function ProductInformation() {
  const { isAdmin } = useAuth();
  const { toast } = useToast();
  const [activeCategory, setActiveCategory] = useState<Category>("Investment Link");
  const [uploading, setUploading] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [assets, setAssets] = useState<Record<string, StoredAsset>>({});
  const [assetsLoading, setAssetsLoading] = useState(true);
  const [pendingDelete, setPendingDelete] = useState<{ product: Product; type: AssetType } | null>(null);

  

  // --- FILE MANAGEMENT LOGIC ---
  /** List what is actually stored for this category (real extensions) and prepare open links. */
  const loadAssets = useCallback(async (category: Category) => {
    setAssetsLoading(true);
    try {
      const { data, error } = await supabase.storage.from(BUCKET).list(category, { limit: 1000 });
      if (error) throw error;
      const found: Record<string, StoredAsset> = {};
      for (const f of data ?? []) {
        const parsed = parseAssetName(f.name);
        if (!parsed) continue;
        const updatedAt = (f.updated_at || f.created_at || null) as string | null;
        const prev = found[parsed.key];
        // If both a .pdf and a .pptx exist (older uploads), offer the newest.
        if (!prev || (updatedAt ?? "") > (prev.updatedAt ?? "")) {
          found[parsed.key] = { path: `${category}/${f.name}`, ext: parsed.ext, updatedAt, url: null };
        }
      }
      const list = Object.values(found);
      if (list.length) {
        const { data: signed, error: signError } = await supabase.storage
          .from(BUCKET).createSignedUrls(list.map((a) => a.path), SIGNED_URL_SECONDS);
        if (signError) throw signError;
        for (const item of signed ?? []) {
          const asset = list.find((a) => a.path === item.path);
          if (asset && item.signedUrl) asset.url = item.signedUrl;
        }
      }
      setAssets(found);
    } catch (error) {
      setAssets({});
      toast({ variant: "destructive", title: "Could not load files", description: error instanceof Error ? error.message : String(error) });
    } finally {
      setAssetsLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadAssets(activeCategory);
    // Signed links expire: refresh them well before that while the page stays open.
    const timer = setInterval(() => loadAssets(activeCategory), (SIGNED_URL_SECONDS - 600) * 1000);
    return () => clearInterval(timer);
  }, [activeCategory, loadAssets]);

  const handleFileUpload = async (productId: string, type: AssetType, file: File) => {
    const key = assetKey(productId, type);
    try {
      setUploading(key);
      const fileExt = (file.name.split('.').pop() || "").toLowerCase();
      const allowed = type === "brochure" ? ["pdf"] : ["pdf", "pptx"];
      if (!allowed.includes(fileExt)) {
        throw new Error(`Please choose a ${allowed.map((e) => "." + e).join(" or ")} file.`);
      }
      const filePath = `${activeCategory}/${key}.${fileExt}`;
      const { error: uploadError } = await supabase.storage.from(BUCKET).upload(filePath, file, {
        upsert: true,
        // Some devices report no type for .pptx; the bucket only accepts these two.
        contentType: fileExt === "pdf" ? "application/pdf"
          : "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      });
      if (uploadError) throw uploadError;
      // Remove an older copy with a different extension so only one version is offered.
      const old = assets[key];
      if (old && old.path !== filePath) {
        await supabase.storage.from(BUCKET).remove([old.path]);
      }
      toast({ title: "Uploaded", description: `${type === "brochure" ? "Brochure" : "Slides"} uploaded successfully.` });
      await loadAssets(activeCategory);
    } catch (error) {
      toast({ variant: "destructive", title: "Upload Failed", description: error instanceof Error ? error.message : String(error) });
    } finally {
      setUploading(null);
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    const asset = assets[assetKey(pendingDelete.product.id, pendingDelete.type)];
    setPendingDelete(null);
    if (!asset) return;
    const { error } = await supabase.storage.from(BUCKET).remove([asset.path]);
    if (error) {
      toast({ variant: "destructive", title: "Error", description: `Failed to remove file: ${error.message}` });
    } else {
      toast({ title: "Removed", description: "File deleted." });
      await loadAssets(activeCategory);
    }
  };

  const openProductModal = (product: Product) => {
    setSelectedProduct(product);
    setModalOpen(true);
  };

  // Close the details modal with Esc.
  useEffect(() => {
    if (!modalOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setModalOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [modalOpen]);

  const lastUpdated = useMemo(() => {
    const times = Object.values(assets).map((a) => a.updatedAt).filter((t): t is string => !!t).sort();
    return times.length ? new Date(times[times.length - 1]) : null;
  }, [assets]);

  /** Open/download control: a real link (opens synchronously, works on iOS) or a disabled state. */
  const renderOpenButton = (product: Product, type: AssetType, compact = false) => {
    const asset = assets[assetKey(product.id, type)];
    const Icon = type === "brochure" ? FileText : Presentation;
    const label = asset ? (asset.ext === "pptx" ? "Download .pptx" : "Open PDF") : (assetsLoading ? "Checking..." : "Not uploaded");
    const base = cn(
      "flex min-h-10 w-full items-center justify-center gap-2 rounded-xl border-2 px-2 transition-all duration-300",
      compact ? "py-2" : "py-2.5",
    );
    if (!asset?.url) {
      return (
        <button type="button" disabled onClick={(e) => e.stopPropagation()}
          className={cn(base, "border-slate-100 bg-slate-50 text-slate-400 cursor-not-allowed")}>
          <Icon className="w-4 h-4" />
          <span className="text-xs font-bold">{label}</span>
        </button>
      );
    }
    return (
      <a
        href={asset.url}
        target="_blank"
        rel="noopener noreferrer"
        download={asset.ext === "pptx" ? `${product.name} slides.pptx` : undefined}
        onClick={(e) => e.stopPropagation()}
        className={cn(base, "border-slate-200 bg-white text-slate-700 hover:border-blue-200 hover:bg-blue-50 hover:text-blue-600")}
      >
        <Icon className="w-4 h-4" />
        <span className="text-xs font-bold">{label}</span>
      </a>
    );
  };

  /** Admin controls: upload/replace and delete (with confirmation). */
  const renderAdminControls = (product: Product, type: AssetType) => {
    const key = assetKey(product.id, type);
    const asset = assets[key];
    return (
      // Clicks here must not also open the product details card.
      <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
        <label className="flex-1" title={asset ? "Replace file" : "Upload file"}>
          <div className="flex h-9 w-full cursor-pointer items-center justify-center gap-1 rounded-lg bg-muted text-xs font-semibold text-muted-foreground transition-all duration-300 hover:bg-muted/70">
            {uploading === key ? <Loader2 className="w-3 h-3 animate-spin" /> : <Upload className="w-3 h-3" />}
            {asset ? "Replace" : "Upload"}
          </div>
          <input
            type="file"
            className="hidden"
            accept={type === "brochure" ? ".pdf" : ".pdf,.pptx"}
            disabled={uploading !== null}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) handleFileUpload(product.id, type, file);
            }}
          />
        </label>
        <Button
          variant="ghost"
          className="h-9 w-9 p-0 text-rose-500 hover:bg-rose-50"
          disabled={!asset}
          aria-label={`Delete ${type}`}
          onClick={() => setPendingDelete({ product, type })}
        >
          <Trash2 className="w-3 h-3" />
        </Button>
      </div>
    );
  };

  const currentProducts = useMemo(() => PRODUCTS[activeCategory], [activeCategory]);

  return (
    <DashboardLayout>
      <div>
        <div className="mx-auto max-w-[1400px] space-y-6">
          {/* Header Section */}
          <motion.div 
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 shadow-md"
          >
            {/* Hero: carries the view switch and admin badge, so it stays instead of PageHeader */}
            <div className="relative z-10 p-5 sm:p-8">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 space-y-2">
                  <div className="flex items-center gap-3">
                    <div className="rounded-xl bg-primary/20 p-2">
                      <FolderOpen className="h-6 w-6 text-primary" />
                    </div>
                    <Badge className="rounded-full border-primary/30 bg-primary/20 text-primary">
                      <Sparkles className="h-3 w-3 mr-1" />
                      {Object.keys(PRODUCTS).reduce((acc, cat) => acc + PRODUCTS[cat as keyof typeof PRODUCTS].length, 0)} Products
                    </Badge>
                  </div>
                  <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
                    Product Information
                  </h1>
                  <p className="text-white/60 text-sm">
                    Download brochures and presentation slides for our comprehensive range of Takaful products
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-1 rounded-xl bg-white/10 p-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setViewMode("grid")}
                      aria-label="Grid view"
                      aria-pressed={viewMode === "grid"}
                      className={cn("h-10 w-10 p-0 text-white/60 hover:text-white", viewMode === "grid" && "bg-white/20 text-white")}
                    >
                      <Grid3x3 className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setViewMode("list")}
                      aria-label="List view"
                      aria-pressed={viewMode === "list"}
                      className={cn("h-10 w-10 p-0 text-white/60 hover:text-white", viewMode === "list" && "bg-white/20 text-white")}
                    >
                      <LayoutGrid className="h-4 w-4" />
                    </Button>
                  </div>
                  {isAdmin && (
                    <Badge className="rounded-full border-amber-500/30 bg-amber-500/20 px-3 py-1.5 text-amber-300">
                      <ShieldCheck className="h-3 w-3 mr-1" />
                      Admin Mode
                    </Badge>
                  )}
                </div>
              </div>
            </div>
          </motion.div>

          {/* Category Tabs */}
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
            className="flex justify-center"
          >
            <Tabs 
              value={activeCategory} 
              onValueChange={(v) => setActiveCategory(v as Category)}
              className="w-full max-w-md"
            >
              <TabsList className="grid h-auto w-full grid-cols-2 rounded-xl p-1">
                <TabsTrigger 
                  value="Investment Link" 
                  className="min-h-10 rounded-lg py-2.5 transition-all duration-300 data-[state=active]:bg-white data-[state=active]:shadow-md"
                >
                  <TrendingUp className="h-4 w-4 mr-2" />
                  Investment Link
                </TabsTrigger>
                <TabsTrigger 
                  value="Traditional"
                  className="min-h-10 rounded-lg py-2.5 transition-all duration-300 data-[state=active]:bg-white data-[state=active]:shadow-md"
                >
                  <ShieldCheck className="h-4 w-4 mr-2" />
                  Traditional
                </TabsTrigger>
              </TabsList>
            </Tabs>
          </motion.div>

          {/* Stats Cards */}
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.15 }}
            className="grid grid-cols-2 gap-4 lg:grid-cols-4"
          >
            <ProductStat label="Investment Link Products" value={PRODUCTS["Investment Link"].length} icon={TrendingUp} tone="text-blue-600 bg-blue-50" />
            <ProductStat label="Traditional Products" value={PRODUCTS["Traditional"].length} icon={ShieldCheck} tone="text-purple-600 bg-purple-50" />
            <ProductStat
              label="Total Products"
              value={PRODUCTS["Investment Link"].length + PRODUCTS["Traditional"].length}
              icon={Gem}
              tone="text-emerald-600 bg-emerald-50"
            />
            <ProductStat
              label="Files Last Updated"
              value={assetsLoading ? "..." : lastUpdated ? formatMytDate(lastUpdated) : "No files yet"}
              icon={Clock}
              tone="text-amber-600 bg-amber-50"
              small
            />
          </motion.div>

          {/* Product Grid/List */}
          <motion.div 
            variants={staggerContainer}
            initial="initial"
            animate="animate"
            className={cn(
              "transition-all duration-500",
              viewMode === "grid" 
                ? "grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" 
                : "space-y-4"
            )}
          >
            <AnimatePresence>
              {currentProducts.map((product, index) => (
                <motion.div
                  key={product.id}
                  variants={fadeInUp}
                  layout
                >
                  <Card 
                    className={cn(
                      "group relative h-full cursor-pointer overflow-hidden rounded-2xl border-none bg-card shadow-md transition-all duration-500 hover:shadow-xl",
                      viewMode === "list" && "flex"
                    )}
                    onClick={() => openProductModal(product)}
                  >
                    {/* Gradient Border Effect on Hover */}
                    <div className={cn(
                      "absolute inset-0 bg-gradient-to-r opacity-0 group-hover:opacity-100 transition-opacity duration-500 rounded-2xl",
                      product.color
                    )} style={{ padding: 2, margin: -2, zIndex: 0 }} />
                    
                    <CardContent className={cn(
                      "relative z-10 h-full rounded-2xl bg-card p-4 sm:p-6",
                      viewMode === "list" && "flex-1"
                    )}>
                      <div className="flex justify-between items-start mb-4">
                        <motion.div 
                          whileHover={{ scale: 1.1, rotate: 5 }}
                          className={cn(
                            "p-4 rounded-2xl transition-all duration-500 bg-gradient-to-br",
                            product.color
                          )}
                        >
                          <div className="text-white">{product.icon}</div>
                        </motion.div>
                        <Badge className={cn("rounded-full text-[11px] font-medium", product.badgeColor)}>
                          {activeCategory === "Investment Link" ? "Investment" : "Traditional"}
                        </Badge>
                      </div>

                      <div className="mb-3">
                        <h3 className="text-lg font-semibold leading-tight">{product.name}</h3>
                        <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{product.description}</p>
                      </div>

                      {/* FIXED: Feature Badges with better visibility */}
                      {viewMode === "grid" && (
                        <div className="flex flex-wrap gap-2 mb-4">
                          {product.features.slice(0, 3).map((feature: string, idx: number) => (
                            <Badge 
                              key={idx} 
                              variant="secondary"
                              className="rounded-full border-none text-[11px] font-medium"
                            >
                              {feature.length > 15 ? feature.substring(0, 12) + "..." : feature}
                            </Badge>
                          ))}
                          {product.features.length > 3 && (
                            <Badge
                              variant="outline"
                              className="rounded-full text-[11px] font-medium"
                            >
                              +{product.features.length - 3} more
                            </Badge>
                          )}
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-3 pt-2">
                        {/* Brochure Section */}
                        <div className="space-y-2">
                          <p className="flex items-center justify-center gap-1 text-center text-xs font-medium uppercase tracking-wider text-muted-foreground">
                            <FileText className="h-3 w-3" />
                            Brochure
                          </p>
                          {renderOpenButton(product, 'brochure')}
                          {isAdmin && renderAdminControls(product, 'brochure')}
                        </div>

                        {/* Slides Section */}
                        <div className="space-y-2">
                          <p className="flex items-center justify-center gap-1 text-center text-xs font-medium uppercase tracking-wider text-muted-foreground">
                            <Presentation className="h-3 w-3" />
                            Slides
                          </p>
                          {renderOpenButton(product, 'slide')}
                          {isAdmin && renderAdminControls(product, 'slide')}
                        </div>
                      </div>

                      {/* View Details Link */}
                      <motion.div 
                        className="pt-4 mt-2 border-t border-slate-100"
                        whileHover={{ x: 5 }}
                      >
                        <Button 
                          variant="ghost" 
                          size="sm" 
                          className="h-10 w-full gap-1 text-xs font-semibold text-primary hover:bg-primary/5"
                          onClick={(e) => {
                            e.stopPropagation();
                            openProductModal(product);
                          }}
                        >
                          <Eye className="h-3 w-3" />
                          View Details
                          <ChevronRight className="h-3 w-3" />
                        </Button>
                      </motion.div>
                    </CardContent>
                  </Card>
                </motion.div>
              ))}
            </AnimatePresence>
          </motion.div>
        </div>
      </div>

      {/* Product Details Modal */}
      <AnimatePresence>
        {modalOpen && selectedProduct && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
            onClick={() => setModalOpen(false)}
          >
            <motion.div 
              initial={{ scale: 0.9, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.9, opacity: 0, y: 20 }}
              transition={{ type: "spring", damping: 25, stiffness: 300 }}
              role="dialog"
              aria-modal="true"
              aria-label={selectedProduct.name}
              className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl bg-card shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Header with Gradient */}
              <div className={cn("bg-gradient-to-r p-5 text-white sm:p-6", selectedProduct.color)}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="p-3 rounded-xl bg-white/20 backdrop-blur-sm">
                      {selectedProduct.icon}
                    </div>
                    <div>
                      <h2 className="break-words text-xl font-bold">{selectedProduct.name}</h2>
                      <Badge className="mt-1 rounded-full border-none bg-white/20 text-[11px] text-white">
                        {activeCategory === "Investment Link" ? "Investment Link" : "Traditional"}
                      </Badge>
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setModalOpen(false)}
                    aria-label="Close"
                    className="h-10 w-10 shrink-0 rounded-full p-0 text-white hover:bg-white/20"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              </div>

              <div className="space-y-5 p-5 sm:p-6">
                <div>
                  <p className="text-sm text-slate-600 leading-relaxed">{selectedProduct.description}</p>
                </div>

                <div>
                  <p className="mb-3 flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                    Key Features
                  </p>
                  <div className="grid grid-cols-1 gap-2">
                    {selectedProduct.features.map((feature: string, idx: number) => (
                      <motion.div 
                        key={idx}
                        initial={{ opacity: 0, x: -20 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: idx * 0.05 }}
                        className="flex items-center gap-2 text-sm p-2 rounded-lg bg-slate-50"
                      >
                        <CheckCircle2 className="h-4 w-4 text-emerald-500 flex-shrink-0" />
                        <span className="text-slate-700">{feature}</span>
                      </motion.div>
                    ))}
                  </div>
                </div>

                <div className="border-t pt-4">
                  <p className="mb-3 flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    <Download className="h-3 w-3" />
                    Quick Actions
                  </p>
                  <div className="grid grid-cols-2 gap-3">
                    {renderOpenButton(selectedProduct, 'brochure', true)}
                    {renderOpenButton(selectedProduct, 'slide', true)}
                  </div>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AlertDialog open={pendingDelete !== null} onOpenChange={(open) => !open && setPendingDelete(null)}>
        <AlertDialogContent className="w-[calc(100vw-2rem)] rounded-2xl sm:max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this file?</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDelete
                ? `The ${pendingDelete.type === "brochure" ? "brochure" : "slides"} for ${pendingDelete.product.name} will be removed for everyone.`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className="bg-rose-600 hover:bg-rose-700" onClick={confirmDelete}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </DashboardLayout>
  );
}
function ProductStat({ label, value, icon: Icon, tone, small }: {
  label: string;
  value: React.ReactNode;
  icon: LucideIcon;
  tone: string;
  small?: boolean;
}) {
  return (
    <Card className="rounded-2xl">
      <CardContent className="flex items-start justify-between gap-2 p-4">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">{label}</p>
          <p className={cn("font-bold", small ? "text-base sm:text-lg" : "text-2xl sm:text-3xl")}>{value}</p>
        </div>
        <div className={cn("shrink-0 rounded-xl p-2", tone)}><Icon className="h-5 w-5" /></div>
      </CardContent>
    </Card>
  );
}

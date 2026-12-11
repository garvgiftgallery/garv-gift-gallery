import React, { useState, useEffect, useMemo } from 'react';
import { collection, getDocs, query, orderBy } from 'firebase/firestore';
import { db } from '../firebase';
import TriageQueue from '../components/admin/TriageQueue';
import ProductEditDrawer from '../components/admin/ProductEditDrawer';
import { analyzeProductImage } from '../utils/aiAgent';

const TriageDashboard = () => {
  const [pendingImages, setPendingImages] = useState([]);
  const [selectedImage, setSelectedImage] = useState(null);
  const [products, setProducts] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [isProcessing, setIsProcessing] = useState(false);

  useEffect(() => {
    fetchProducts();
  }, []);

  const fetchProducts = async () => {
    try {
      const q = query(collection(db, 'products'), orderBy('name', 'asc'));
      const snap = await getDocs(q);
      setProducts(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    } catch (err) {
      console.error("Error fetching products:", err);
    }
  };

  const filteredSearchResults = useMemo(() => {
    if (!searchQuery.trim()) return [];
    const q = searchQuery.toLowerCase();
    return products.filter(p => 
      (p.name || '').toLowerCase().includes(q) || 
      (p.category || p.cat || '').toLowerCase().includes(q) ||
      (p.tags || []).some(t => t.toLowerCase().includes(q))
    );
  }, [products, searchQuery]);

  const resolveImageFile = async (imgObj) => {
    if (!imgObj) return null;
    if (imgObj.file) return imgObj.file;
    if (imgObj.url) {
      const response = await fetch(imgObj.url);
      const blob = await response.blob();
      return new File([blob], imgObj.name || 'triage-image.jpg', { type: blob.type || 'image/jpeg' });
    }
    return null;
  };

  // 1. MATCH EXISTING PRODUCT
  const handleMatchTarget = async (product) => {
    setSelectedProduct(product);
    setIsDrawerOpen(true);

    if (selectedImage) {
      setIsProcessing(true);
      try {
        const fileToAnalyze = await resolveImageFile(selectedImage);
        if (fileToAnalyze) {
          const aiData = await analyzeProductImage(fileToAnalyze);
          if (aiData) {
            setSelectedProduct(prev => {
              if (!prev || prev.id !== product.id) return prev;
              return {
                ...prev,
                name: prev.name || aiData.name || '',
                retail: prev.retail && prev.retail > 0 ? prev.retail : (aiData.retail || 0),
                ws: prev.ws && prev.ws > 0 ? prev.ws : (aiData.ws || 0),
                bulk: prev.bulk && prev.bulk > 0 ? prev.bulk : (aiData.bulk || 0),
                cartonSize: prev.cartonSize || aiData.cartonSize || '',
                category: prev.category || prev.cat || aiData.category || '',
                tagsInput: prev.tagsInput || (prev.tags && prev.tags.length > 0 ? prev.tags.join(', ') : (aiData.tagsInput || ''))
              };
            });
          }
        }
      } catch (err) {
        console.warn("AI analysis bypassed or limit reached. You can edit manually.", err);
      } finally {
        setIsProcessing(false);
      }
    }
  };

  // 2. CREATE NEW PRODUCT ENTRY
  const handleCreateNewProduct = async () => {
    const blankProduct = {
      name: searchQuery || '',
      retail: 0,
      ws: 0,
      bulk: 0,
      retailMoq: 1,
      wsMoq: 1,
      bulkMoq: 1,
      packSize: 1,
      cartonSize: '',
      stock: 100,
      category: '',
      tagsInput: '',
      desc: '',
      images: selectedImage ? [selectedImage.url] : [],
      variantLabel: '',
      variants: [],
      isPublished: true
    };

    setSelectedProduct(blankProduct);
    setIsDrawerOpen(true);

    if (selectedImage) {
      setIsProcessing(true);
      try {
        const fileToAnalyze = await resolveImageFile(selectedImage);
        if (fileToAnalyze) {
          const aiData = await analyzeProductImage(fileToAnalyze);
          if (aiData) {
            setSelectedProduct(prev => ({
              ...prev,
              name: aiData.name || prev.name,
              retail: aiData.retail || prev.retail,
              ws: aiData.ws || prev.ws,
              bulk: aiData.bulk || prev.bulk,
              cartonSize: aiData.cartonSize || prev.cartonSize,
              category: aiData.category || prev.category,
              tagsInput: aiData.tagsInput || prev.tagsInput
            }));
          }
        }
      } catch (err) {
        console.warn("AI extraction bypassed or limit reached. Proceeding with manual input.", err);
      } finally {
        setIsProcessing(false);
      }
    }
  };

  return (
    <div className="flex h-screen w-full bg-[#F9F8F6] fixed inset-0 overflow-hidden">
      {/* LEFT PANEL: High-Res Reference Inspector */}
      <div className="w-1/2 p-8 flex flex-col items-center justify-center bg-gray-100/50 border-r border-gray-200 h-full relative">
        {selectedImage ? (
          <div className="flex flex-col items-center gap-3">
            <img 
              src={selectedImage.url} 
              className="max-h-[75vh] object-contain rounded-xl shadow-2xl border bg-white" 
              alt="Reference" 
            />
            <span className="text-xs font-mono text-gray-500 bg-gray-200 px-3 py-1 rounded-full">
              {selectedImage.name}
            </span>
          </div>
        ) : (
          <div className="text-gray-400 text-sm font-semibold border-2 border-dashed border-gray-300 p-12 rounded-xl bg-white/50 text-center">
            Select or upload staged images to start triaging
          </div>
        )}
      </div>

      {/* RIGHT PANEL: Queue, Search & Target Matching */}
      <div className="w-1/2 p-8 overflow-y-auto h-full flex flex-col gap-6">
        <div className="flex justify-between items-start">
          <div>
            <h1 className="text-2xl font-black uppercase tracking-wider text-gray-900">Triage Pipeline</h1>
            <p className="text-xs text-gray-500 mt-1">Inspect staged image, search product, or create new catalog item.</p>
          </div>
          <button 
            onClick={handleCreateNewProduct} 
            className="px-4 py-2 bg-[#D4AF37] text-white rounded-lg text-xs font-bold uppercase tracking-wider hover:bg-[#b5952f] transition shadow-sm whitespace-nowrap"
          >
            + Create New Product
          </button>
        </div>

        {/* Thumbnail Queue: Selecting an image only updates the preview */}
        <TriageQueue 
          pendingImages={pendingImages} 
          setPendingImages={setPendingImages} 
          setIsProcessing={setIsProcessing}
          onImageSelected={(img) => setSelectedImage(img)}
          selectedImage={selectedImage}
        />
        
        <div className="flex flex-col gap-2">
          <label className="text-xs font-bold uppercase tracking-wider text-gray-600">Product Index Search</label>
          <input 
            type="text" 
            placeholder="Search by title, category, or tag (e.g., Brass, Lamp)..." 
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full p-4 border border-gray-300 rounded-lg shadow-sm focus:ring-2 focus:ring-[#D4AF37] focus:outline-none text-sm bg-white" 
          />
        </div>

        {/* Search Results */}
        <div className="flex-1 overflow-y-auto space-y-3 pr-1 hide-scrollbar">
          {filteredSearchResults.map(prod => (
            <div 
              key={prod.id} 
              onClick={() => handleMatchTarget(prod)} 
              className="p-4 bg-white border border-gray-200 rounded-xl cursor-pointer hover:border-[#D4AF37] hover:shadow-md transition flex flex-col gap-2.5 group"
            >
              <div className="flex justify-between items-start">
                <div>
                  <h4 className="font-bold text-gray-900 group-hover:text-[#D4AF37] transition text-base">
                    {prod.name}
                  </h4>
                  <div className="flex items-center gap-2 mt-1 flex-wrap">
                    <span className="text-[10px] bg-[#F9F8F6] border border-[#D4AF37] px-2 py-0.5 rounded text-[#D4AF37] font-bold uppercase tracking-wider">
                      {prod.category || prod.cat || 'UNTAGGED'}
                    </span>
                    <span className="text-xs text-gray-500 font-medium">Stock: {prod.stock ?? 0}</span>
                    {prod.cartonSize && <span className="text-xs text-gray-500 font-medium">| Carton: {prod.cartonSize} pcs</span>}
                  </div>
                </div>
                <button 
                  type="button" 
                  className="text-xs bg-[#111111] text-white px-4 py-2 rounded-md font-bold uppercase tracking-wider group-hover:bg-[#D4AF37] transition shrink-0"
                >
                  Match & Edit
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2 bg-gray-50 p-2.5 rounded-lg text-xs font-semibold text-gray-700 border border-gray-100">
                <div><span className="text-gray-400 font-normal">Ret:</span> ₹{prod.retail || 0} <span className="text-[10px] text-gray-400">(MOQ: {prod.retailMoq || 1})</span></div>
                <div><span className="text-gray-400 font-normal">WS:</span> ₹{prod.ws || 0} <span className="text-[10px] text-gray-400">(MOQ: {prod.wsMoq || 1})</span></div>
                <div><span className="text-gray-400 font-normal">Bulk:</span> ₹{prod.bulk || 0} <span className="text-[10px] text-gray-400">(MOQ: {prod.bulkMoq || 1})</span></div>
              </div>

              {prod.tags && prod.tags.length > 0 && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[10px] text-gray-400 font-bold uppercase">Tags:</span>
                  {prod.tags.map((t, i) => (
                    <span key={i} className="text-[10px] bg-gray-100 text-gray-600 px-2 py-0.5 rounded font-medium">
                      {t}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
          
          {searchQuery && filteredSearchResults.length === 0 && (
            <div className="text-center py-8 bg-white rounded-xl border border-gray-200 p-6 space-y-3">
              <p className="text-sm text-gray-500 font-semibold">No product found matching "{searchQuery}"</p>
              <button 
                onClick={handleCreateNewProduct} 
                className="px-5 py-2.5 bg-black text-white text-xs font-bold uppercase tracking-wider rounded-lg hover:bg-gray-800 transition"
              >
                + Create "{searchQuery}" As New Product
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Product Edit Drawer */}
      {isDrawerOpen && (
        <ProductEditDrawer 
          item={selectedProduct} 
          activeImage={selectedImage} 
          onClose={() => setIsDrawerOpen(false)} 
          onSaveSuccess={() => {
            if (selectedImage) {
              setPendingImages(prev => {
                const currentIndex = prev.findIndex(img => img.id === selectedImage.id);
                const nextQueue = prev.filter(img => img.id !== selectedImage.id);
                
                if (nextQueue.length > 0) {
                  const nextIndex = currentIndex < nextQueue.length ? currentIndex : nextQueue.length - 1;
                  setSelectedImage(nextQueue[nextIndex]);
                } else {
                  setSelectedImage(null);
                }
                
                return nextQueue;
              });
            }
            fetchProducts();
          }}
        />
      )}

      {/* Non-Blocking Processing Indicator */}
      {isProcessing && (
        <div className="fixed bottom-6 left-6 z-[100] flex items-center gap-3 bg-white px-5 py-3 rounded-xl shadow-2xl border border-gray-200">
          <div className="animate-spin rounded-full h-4 w-4 border-2 border-t-transparent border-[#D4AF37]" />
          <span className="text-xs font-bold text-gray-700">AI Reading Packaging... (You can edit now)</span>
        </div>
      )}
    </div>
  );
};

export default TriageDashboard;
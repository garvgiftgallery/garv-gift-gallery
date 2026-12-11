import React, { useState, useEffect } from 'react';
import { updateDoc, doc, addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { ref, uploadBytesResumable, getDownloadURL } from 'firebase/storage';
import { db, storage } from '../../firebase';
import DOMPurify from 'dompurify';
import heic2any from 'heic2any';

const QUICK_TAGS = ["Brass", "Gift", "Corporate", "Home Decor", "Premium", "Diwali", "Lamp", "Handicraft"];

const ProductEditDrawer = ({ item, activeImage, onClose, onSaveSuccess }) => {
  const [formData, setFormData] = useState({
    name: '', retail: 0, ws: 0, bulk: 0, 
    retailMoq: 1, wsMoq: 1, bulkMoq: 1, 
    packSize: 1, cartonSize: '', stock: 100, 
    category: '', tagsInput: '', desc: '', images: [], 
    variantLabel: '', variants: [], isPublished: true
  });
  const [isSaving, setIsSaving] = useState(false);
  const [isUploadingVariantImg, setIsUploadingVariantImg] = useState(false);

  useEffect(() => {
    if (item) {
      setFormData({
        ...item,
        tagsInput: item.tagsInput || (item.tags ? item.tags.join(', ') : ''),
        variants: item.variants || [],
        isPublished: item.id ? Boolean(item.isPublished) : (item.isPublished ?? true)
      });
    }
  }, [item]);

  const convertToWebP = async (originalFile) => {
    let fileToProcess = originalFile;
    const isHeic = originalFile.type === "image/heic" || originalFile.type === "image/heif" || originalFile.name?.toLowerCase().endsWith(".heic");
    if (isHeic) {
      try {
        const convertedBlob = await heic2any({ blob: originalFile, toType: "image/jpeg", quality: 0.9 });
        const finalBlob = Array.isArray(convertedBlob) ? convertedBlob[0] : convertedBlob;
        fileToProcess = new File([finalBlob], originalFile.name.replace(/\.[^/.]+$/, ".jpg"), { type: "image/jpeg" });
      } catch (error) {
        throw new Error("Failed to process HEIC file.");
      }
    }
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(fileToProcess);
      reader.onload = (event) => {
        const img = new Image();
        img.src = event.target.result;
        img.onload = () => {
          const canvas = document.createElement('canvas');
          const MAX_WIDTH = 1200;
          let width = img.width;
          let height = img.height;

          if (width > MAX_WIDTH) {
            height = Math.round((height * MAX_WIDTH) / width);
            width = MAX_WIDTH;
          }

          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);

          canvas.toBlob((blob) => {
            if (blob) {
              resolve(new File([blob], (originalFile.name || 'product').replace(/\.[^/.]+$/, "") + ".webp", { type: "image/webp" }));
            } else {
              reject(new Error("Canvas conversion failed"));
            }
          }, 'image/webp', 0.85); 
        };
        img.onerror = () => reject(new Error("Failed to load image onto canvas"));
      };
      reader.onerror = (error) => reject(error);
    });
  };

  const uploadActiveStagedImage = async (imgObj) => {
    if (!imgObj) return null;
    // If it's already a permanent Firebase Storage link, reuse it
    if (typeof imgObj.url === 'string' && (imgObj.url.startsWith('http') && !imgObj.url.includes('blob:'))) {
      return imgObj.url;
    }

    let fileToUpload = imgObj.file;
    if (!fileToUpload && imgObj.url) {
      const response = await fetch(imgObj.url);
      const blob = await response.blob();
      fileToUpload = new File([blob], imgObj.name || 'product-image.jpg', { type: blob.type || 'image/jpeg' });
    }

    if (!fileToUpload) return null;

    const webpFile = await convertToWebP(fileToUpload);
    const storageRef = ref(storage, `product-images/${Date.now()}-${webpFile.name}`);
    const uploadTask = await uploadBytesResumable(storageRef, webpFile);
    return await getDownloadURL(uploadTask.ref);
  };

  const handleVariantImageUpload = async (index, event) => {
    const file = event.target.files[0];
    if (!file) return;
    setIsUploadingVariantImg(true);
    try {
      const webpFile = await convertToWebP(file);
      const storageRef = ref(storage, `product-images/${Date.now()}-var-${webpFile.name}`);
      const uploadTask = await uploadBytesResumable(storageRef, webpFile);
      const finalUrl = await getDownloadURL(uploadTask.ref);

      const newVariants = [...(formData.variants || [])];
      newVariants[index].image = finalUrl; 
      setFormData(prev => ({ ...prev, variants: newVariants }));
    } catch (error) {
      alert('Variant image upload failed: ' + error.message);
    } finally {
      setIsUploadingVariantImg(false);
    }
  };

  const handleAddVariant = () => {
    setFormData(prev => ({ 
      ...prev, 
      variants: [...(prev.variants || []), { name: '', retail: '', ws: '', bulk: '', image: '' }] 
    }));
  };

  const handleVariantChange = (index, field, value) => {
    const newVariants = [...(formData.variants || [])];
    newVariants[index][field] = value;
    setFormData(prev => ({ ...prev, variants: newVariants }));
  };

  const handleRemoveVariant = (index) => {
    setFormData(prev => ({
      ...prev,
      variants: prev.variants.filter((_, i) => i !== index)
    }));
  };

  const addQuickTag = (tag) => {
    setFormData(prev => {
      const current = prev.tagsInput || '';
      if (current.toLowerCase().includes(tag.toLowerCase())) return prev;
      return { ...prev, tagsInput: current ? `${current}, ${tag}` : tag };
    });
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const validVariants = (formData.variants || []).filter(v => v.name && v.name.trim() !== '');
      const tagsArray = formData.tagsInput 
        ? formData.tagsInput.split(',').map(t => DOMPurify.sanitize(t.trim())).filter(t => t) 
        : (formData.tags || []);

      let updatedImages = [...(formData.images || [])];
      
      // Upload staged active image to permanent Firebase Storage if present
      if (activeImage) {
        const permanentUrl = await uploadActiveStagedImage(activeImage);
        if (permanentUrl && !updatedImages.includes(permanentUrl)) {
          updatedImages.push(permanentUrl);
        }
      }

      const payload = {
        name: DOMPurify.sanitize(formData.name || ''),
        desc: DOMPurify.sanitize(formData.desc || ''),
        category: DOMPurify.sanitize(formData.category || formData.cat || ''),
        tags: tagsArray,
        stock: Number(formData.stock) || 0,
        retail: Number(formData.retail) || 0,
        ws: Number(formData.ws) || 0,
        bulk: Number(formData.bulk) || 0,
        retailMoq: Number(formData.retailMoq) || 1,
        wsMoq: Number(formData.wsMoq) || 1,
        bulkMoq: Number(formData.bulkMoq) || 1,
        packSize: Number(formData.packSize) || 1,
        cartonSize: formData.cartonSize ? Number(formData.cartonSize) : null,
        images: updatedImages,
        variantLabel: validVariants.length > 0 ? DOMPurify.sanitize(formData.variantLabel || 'Option') : '',
        variants: validVariants.map(v => ({
          name: DOMPurify.sanitize(v.name.trim()),
          retail: v.retail ? Number(v.retail) : null,
          ws: v.ws ? Number(v.ws) : null,
          bulk: v.bulk ? Number(v.bulk) : null,
          image: v.image || null
        })),
        isPublished: Boolean(formData.isPublished),
        updatedAt: serverTimestamp()
      };

      if (formData.id) {
        await updateDoc(doc(db, 'products', formData.id), payload);
      } else {
        await addDoc(collection(db, 'products'), { ...payload, createdAt: serverTimestamp() });
      }

      onSaveSuccess();
      onClose();
    } catch (err) {
      console.error(err);
      alert("Error saving product: " + err.message);
    } finally {
      setIsSaving(false);
    }
  };

  const handleKeyDown = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      handleSave();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end pointer-events-none" onKeyDown={handleKeyDown}>
      <div className="absolute inset-0 bg-black/10 pointer-events-auto transition-opacity" onClick={onClose} />
      
      <div className="relative w-full max-w-lg bg-white h-full p-6 shadow-2xl overflow-y-auto z-50 flex flex-col justify-between pointer-events-auto border-l border-gray-300">
        <div className="space-y-5">
          <div className="flex justify-between items-center border-b pb-4">
            <h2 className="text-xl font-bold uppercase tracking-wide text-gray-900">
              {formData.id ? 'Match & Edit Product' : '✨ New Product Entry'}
            </h2>
            <button onClick={onClose} className="text-3xl text-gray-400 hover:text-black leading-none">&times;</button>
          </div>

          <div className="bg-gray-50 p-4 rounded-xl border border-gray-200">
            <label className="block text-xs font-bold uppercase text-gray-500 mb-2">Attached Photos</label>
            <div className="flex flex-wrap gap-2">
              {formData.images?.map((img, idx) => (
                <div key={idx} className="w-16 h-16 rounded border overflow-hidden relative">
                  <img src={img} alt="Product" className="w-full h-full object-cover" />
                </div>
              ))}
              {activeImage && (
                <div className="w-16 h-16 rounded border-2 border-[#D4AF37] overflow-hidden relative shadow-md">
                  <div className="absolute inset-0 bg-[#D4AF37]/20 flex items-center justify-center">
                    <span className="text-[7px] font-black text-black bg-[#D4AF37] px-1 py-0.5 rounded shadow uppercase">NEW</span>
                  </div>
                  <img src={activeImage.url} alt="To Attach" className="w-full h-full object-cover" />
                </div>
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold uppercase text-gray-700 mb-1">Product Title</label>
            <input 
              required
              placeholder="e.g. Pure Brass Lotus Diya"
              value={formData.name || ''} 
              onChange={e => setFormData({...formData, name: e.target.value})} 
              className="w-full p-3 border border-gray-300 rounded focus:ring-2 focus:ring-[#D4AF37] focus:outline-none" 
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold uppercase text-gray-700 mb-1">Category (Pill)</label>
              <input 
                placeholder="e.g. Lamps, Brass"
                value={formData.category || ''} 
                onChange={e => setFormData({...formData, category: e.target.value})} 
                className="w-full p-2.5 border border-gray-300 rounded focus:outline-none focus:ring-1 focus:ring-[#D4AF37]" 
              />
            </div>
            <div>
              <label className="block text-xs font-bold uppercase text-gray-700 mb-1">Stock Qty</label>
              <input 
                type="number"
                min="0"
                value={formData.stock ?? 100} 
                onChange={e => setFormData({...formData, stock: Number(e.target.value)})} 
                className="w-full p-2.5 border border-gray-300 rounded focus:outline-none focus:ring-1 focus:ring-[#D4AF37]" 
              />
            </div>
          </div>

          <div className="flex items-center justify-between bg-[#F9F8F6] p-3.5 rounded-xl border border-gray-200">
            <div>
              <span className="block text-xs font-bold uppercase text-gray-800 tracking-wide">
                Live on Storefront
              </span>
              <span className="text-[11px] text-gray-500">
                {formData.isPublished ? 'Visible to customers' : 'Hidden draft (Admin only)'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setFormData(prev => ({ ...prev, isPublished: !prev.isPublished }))}
              className={`w-12 h-6 rounded-full p-1 flex items-center transition-colors duration-200 ${
                formData.isPublished ? 'bg-[#D4AF37]' : 'bg-gray-300'
              }`}
            >
              <div
                className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform duration-200 ${
                  formData.isPublished ? 'translate-x-6' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2 bg-gray-50 p-3 rounded-lg border border-gray-200">
            <div>
              <label className="block text-[10px] font-bold uppercase text-gray-500 mb-1">Retail (₹)</label>
              <input 
                type="number" 
                value={formData.retail || ''} 
                onChange={e => setFormData({...formData, retail: Number(e.target.value)})} 
                className="w-full p-2 border border-gray-300 rounded text-sm font-semibold" 
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-gray-500 mb-1">Wholesale (₹)</label>
              <input 
                type="number" 
                value={formData.ws || ''} 
                onChange={e => setFormData({...formData, ws: Number(e.target.value)})} 
                className="w-full p-2 border border-gray-300 rounded text-sm font-semibold" 
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-gray-500 mb-1">Bulk (₹)</label>
              <input 
                type="number" 
                value={formData.bulk || ''} 
                onChange={e => setFormData({...formData, bulk: Number(e.target.value)})} 
                className="w-full p-2 border border-gray-300 rounded text-sm font-semibold" 
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 bg-gray-50 p-3 rounded-lg border border-gray-100">
            <div>
              <label className="block text-[10px] font-bold uppercase text-gray-500 mb-1">Ret MOQ</label>
              <input 
                type="number" 
                min="1"
                value={formData.retailMoq || 1} 
                onChange={e => setFormData({...formData, retailMoq: Number(e.target.value)})} 
                className="w-full p-2 border border-gray-300 rounded text-xs" 
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-gray-500 mb-1">WS MOQ</label>
              <input 
                type="number" 
                min="1"
                value={formData.wsMoq || 1} 
                onChange={e => setFormData({...formData, wsMoq: Number(e.target.value)})} 
                className="w-full p-2 border border-gray-300 rounded text-xs" 
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-gray-500 mb-1">Bulk MOQ</label>
              <input 
                type="number" 
                min="1"
                value={formData.bulkMoq || 1} 
                onChange={e => setFormData({...formData, bulkMoq: Number(e.target.value)})} 
                className="w-full p-2 border border-gray-300 rounded text-xs" 
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold uppercase text-gray-700 mb-1">Tags (Comma Separated)</label>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {QUICK_TAGS.map(tag => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => addQuickTag(tag)}
                  className="bg-gray-100 border border-gray-300 text-gray-700 text-[10px] font-bold px-2 py-1 rounded hover:bg-[#D4AF37] hover:text-white transition uppercase tracking-wider"
                >
                  + {tag}
                </button>
              ))}
            </div>
            <input 
              type="text" 
              placeholder="e.g. brass, gift, corporate"
              value={formData.tagsInput || ''} 
              onChange={e => setFormData({...formData, tagsInput: e.target.value})} 
              className="w-full p-2.5 border border-gray-300 rounded text-sm focus:outline-none focus:ring-1 focus:ring-[#D4AF37]" 
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold uppercase text-gray-700 mb-1">Pack Size</label>
              <input 
                type="number" 
                min="1"
                value={formData.packSize || 1} 
                onChange={e => setFormData({...formData, packSize: Number(e.target.value)})} 
                className="w-full p-2.5 border border-gray-300 rounded text-sm" 
              />
            </div>
            <div>
              <label className="block text-xs font-bold uppercase text-gray-700 mb-1">Master Carton Size</label>
              <input 
                type="number" 
                min="1"
                placeholder="Optional"
                value={formData.cartonSize || ''} 
                onChange={e => setFormData({...formData, cartonSize: e.target.value})} 
                className="w-full p-2.5 border border-gray-300 rounded text-sm" 
              />
            </div>
          </div>

          <div className="bg-gray-50 p-4 rounded-xl border border-gray-200 space-y-3">
            <div className="flex justify-between items-center">
              <label className="block text-xs font-bold uppercase text-gray-800">Variants / Options</label>
              <button 
                type="button" 
                onClick={handleAddVariant} 
                className="text-[10px] bg-white border border-gray-300 text-gray-800 px-2.5 py-1 rounded hover:bg-gray-100 font-bold uppercase tracking-wider shadow-sm"
              >
                + Add Option
              </button>
            </div>

            {formData.variants?.length > 0 ? (
              <div className="space-y-3">
                <div>
                  <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">Variant Category Label</label>
                  <input 
                    type="text" 
                    placeholder="e.g. Finish, Color, Size" 
                    value={formData.variantLabel || ''} 
                    onChange={e => setFormData({...formData, variantLabel: e.target.value})} 
                    className="w-full p-2 border border-gray-300 rounded text-sm focus:outline-none focus:ring-1 focus:ring-[#D4AF37]" 
                  />
                </div>

                <div className="space-y-2">
                  {formData.variants.map((variant, idx) => (
                    <div key={idx} className="flex flex-col gap-2 p-3 bg-white border border-gray-200 rounded-lg shadow-sm">
                      <div className="flex gap-2 items-center">
                        <label className="relative w-11 h-11 bg-gray-100 border border-dashed border-gray-400 rounded overflow-hidden flex-shrink-0 cursor-pointer hover:border-[#D4AF37] flex items-center justify-center transition-colors">
                          {variant.image ? (
                            <img src={variant.image} alt="Variant" className="w-full h-full object-cover" />
                          ) : (
                            <span className="text-gray-400 text-[8px] text-center leading-tight font-bold uppercase">+<br/>Img</span>
                          )}
                          <input 
                            type="file" 
                            accept="image/*, .heic, .heif" 
                            className="hidden" 
                            onChange={(e) => handleVariantImageUpload(idx, e)} 
                            disabled={isUploadingVariantImg} 
                          />
                        </label>

                        <input 
                          type="text" 
                          placeholder={`Option ${idx + 1} Name (e.g. Gold)`} 
                          value={variant.name || ''} 
                          onChange={e => handleVariantChange(idx, 'name', e.target.value)} 
                          className="flex-1 p-2 border border-gray-300 rounded text-sm focus:outline-none focus:ring-1 focus:ring-[#D4AF37]" 
                          required 
                        />
                        
                        <button 
                          type="button" 
                          onClick={() => handleRemoveVariant(idx)} 
                          className="text-red-400 hover:text-red-600 font-bold px-2 text-xl leading-none"
                        >
                          &times;
                        </button>
                      </div>
                      
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className="block text-[9px] font-bold text-gray-400 uppercase">Ret (Opt)</label>
                          <input type="number" placeholder="₹" value={variant.retail || ''} onChange={e => handleVariantChange(idx, 'retail', e.target.value)} className="w-full p-1.5 border border-gray-300 rounded text-xs" />
                        </div>
                        <div>
                          <label className="block text-[9px] font-bold text-gray-400 uppercase">WS (Opt)</label>
                          <input type="number" placeholder="₹" value={variant.ws || ''} onChange={e => handleVariantChange(idx, 'ws', e.target.value)} className="w-full p-1.5 border border-gray-300 rounded text-xs" />
                        </div>
                        <div>
                          <label className="block text-[9px] font-bold text-gray-400 uppercase">Bulk (Opt)</label>
                          <input type="number" placeholder="₹" value={variant.bulk || ''} onChange={e => handleVariantChange(idx, 'bulk', e.target.value)} className="w-full p-1.5 border border-gray-300 rounded text-xs" />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-xs text-gray-400 italic">No variants added yet. Click "+ Add Option" if this item comes in multiple finishes/sizes.</p>
            )}
          </div>

          <div>
            <label className="block text-xs font-bold uppercase text-gray-700 mb-1">Description</label>
            <textarea 
              rows="3" 
              value={formData.desc || ''} 
              onChange={e => setFormData({...formData, desc: e.target.value})} 
              className="w-full p-2.5 border border-gray-300 rounded text-sm focus:outline-none focus:ring-1 focus:ring-[#D4AF37]" 
            />
          </div>
        </div>

        <button 
          onClick={handleSave}
          disabled={isSaving || isUploadingVariantImg}
          className="w-full bg-[#111111] text-white py-4 font-bold uppercase tracking-widest mt-6 rounded hover:bg-black transition flex justify-center items-center gap-2 shadow-lg disabled:opacity-50"
        >
          {isSaving ? 'Uploading & Saving...' : 'Save & Remove From Queue'}
          <span className="text-[10px] text-gray-400 bg-[#222] px-2 py-0.5 rounded border border-gray-700 font-normal">Cmd + Enter</span>
        </button>
      </div>
    </div>
  );
};

export default ProductEditDrawer;
import { useEffect, useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Pencil, Trash2, X, Loader, ImagePlus, ChevronLeft, ToggleLeft, ToggleRight } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { API_CONFIG, type MenuItem } from '../../types';

const BASE = API_CONFIG.BASE_URL;

interface FormState {
  name: string;
  description: string;
  price: string;
  image: string;
  isAvailable: boolean;
}

const EMPTY_FORM: FormState = { name: '', description: '', price: '', image: '', isAvailable: true };

const BizMenu = () => {
  const { user, token } = useAuth();
  const navigate = useNavigate();

  const [items, setItems] = useState<MenuItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Modal state
  const [showModal, setShowModal] = useState(false);
  const [editItem, setEditItem] = useState<MenuItem | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  // Image upload
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const restaurantId = user?.restaurantId;

  // ── Load items ─────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!restaurantId) { navigate('/biz/onboarding'); return; }
    fetchItems();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurantId]);

  async function fetchItems() {
    setLoading(true);
    try {
      const res = await fetch(BASE + API_CONFIG.ENDPOINTS.MENU_GET(restaurantId!));
      const data = await res.json();
      setItems(data.items ?? []);
    } catch {
      setError('Failed to load menu');
    } finally {
      setLoading(false);
    }
  }

  // ── Modal helpers ──────────────────────────────────────────────────────────
  function openCreate() {
    setEditItem(null);
    setForm(EMPTY_FORM);
    setFormError('');
    setShowModal(true);
  }

  function openEdit(item: MenuItem) {
    setEditItem(item);
    setForm({
      name: item.name,
      description: item.description,
      price: String(item.price),
      image: item.image,
      isAvailable: item.isAvailable,
    });
    setFormError('');
    setShowModal(true);
  }

  function closeModal() {
    setShowModal(false);
    setFormError('');
  }

  // ── Image upload ───────────────────────────────────────────────────────────
  async function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('image', file);
      const res = await fetch(BASE + API_CONFIG.ENDPOINTS.UPLOAD_IMAGE, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: fd,
      });
      if (!res.ok) {
        const d = await res.json();
        setFormError(d.error || 'Upload failed');
        return;
      }
      const data = await res.json();
      setForm(f => ({ ...f, image: BASE + data.url }));
    } catch {
      setFormError('Upload failed');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  // ── Save (create / update) ─────────────────────────────────────────────────
  async function handleSave() {
    setFormError('');
    const name = form.name.trim();
    if (!name) { setFormError('Name is required'); return; }
    const price = parseFloat(form.price);
    if (isNaN(price) || price < 0) { setFormError('Enter a valid price'); return; }

    setSaving(true);
    try {
      const body = {
        name,
        description: form.description.trim(),
        price,
        image: form.image.trim() || null,
        isAvailable: form.isAvailable,
      };

      let res: Response;
      if (editItem) {
        res = await fetch(BASE + API_CONFIG.ENDPOINTS.BIZ_MENU_UPDATE(editItem.id), {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify(body),
        });
      } else {
        res = await fetch(BASE + API_CONFIG.ENDPOINTS.BIZ_MENU_CREATE, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify(body),
        });
      }

      if (!res.ok) {
        const d = await res.json();
        setFormError(d.error || 'Save failed');
        return;
      }

      const data = await res.json();
      if (editItem) {
        setItems(prev => prev.map(i => (i.id === editItem.id ? data.item : i)));
      } else {
        setItems(prev => [...prev, data.item]);
      }
      closeModal();
    } catch {
      setFormError('Save failed');
    } finally {
      setSaving(false);
    }
  }

  // ── Delete ─────────────────────────────────────────────────────────────────
  async function handleDelete(item: MenuItem) {
    if (!confirm(`Delete "${item.name}"?`)) return;
    try {
      await fetch(BASE + API_CONFIG.ENDPOINTS.BIZ_MENU_DELETE(item.id), {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      setItems(prev => prev.filter(i => i.id !== item.id));
    } catch {
      alert('Delete failed');
    }
  }

  // ── Toggle availability ────────────────────────────────────────────────────
  async function handleToggle(item: MenuItem) {
    try {
      const res = await fetch(BASE + API_CONFIG.ENDPOINTS.BIZ_MENU_UPDATE(item.id), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ isAvailable: !item.isAvailable }),
      });
      if (res.ok) {
        const data = await res.json();
        setItems(prev => prev.map(i => (i.id === item.id ? data.item : i)));
      }
    } catch {
      // silent
    }
  }

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-[#fcfbf9] flex flex-col">
      {/* Header */}
      <div className="bg-[#123524] px-5 pt-12 pb-6 flex items-center gap-3">
        <button onClick={() => navigate('/biz/dashboard')} className="text-white/70 hover:text-white transition-colors">
          <ChevronLeft size={22} />
        </button>
        <div className="flex-1">
          <h1 className="text-white font-extrabold text-xl tracking-tight">Menu</h1>
          <p className="text-white/60 text-xs mt-0.5">{items.length} item{items.length !== 1 ? 's' : ''}</p>
        </div>
        <button
          onClick={openCreate}
          className="flex items-center gap-1.5 bg-white text-[#123524] font-bold text-sm px-4 py-2 rounded-xl shadow hover:bg-white/90 transition-colors"
        >
          <Plus size={16} /> Add Item
        </button>
      </div>

      {/* Body */}
      <div className="p-5 flex-1">
        {loading ? (
          <div className="flex items-center justify-center py-16 text-gray-400 gap-2">
            <Loader size={18} className="animate-spin" /> Loading...
          </div>
        ) : error ? (
          <p className="text-center text-red-500 py-12">{error}</p>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 gap-4">
            <div className="w-16 h-16 rounded-2xl bg-[#123524]/10 flex items-center justify-center">
              <ImagePlus size={28} className="text-[#123524]/50" />
            </div>
            <div className="text-center">
              <p className="font-bold text-gray-700">No menu items yet</p>
              <p className="text-gray-400 text-sm mt-1">Add your first item to get started</p>
            </div>
            <button
              onClick={openCreate}
              className="bg-[#123524] text-white font-bold px-6 py-2.5 rounded-xl hover:bg-[#1a4a30] transition-colors"
            >
              Add Item
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {items.map(item => (
              <div
                key={item.id}
                className={`bg-white rounded-2xl shadow-[0_2px_10px_rgba(0,0,0,0.04)] border overflow-hidden flex items-stretch gap-0 transition-all ${
                  item.isAvailable ? 'border-gray-100' : 'border-gray-200 opacity-60'
                }`}
              >
                {/* Image */}
                <div className="w-24 h-24 shrink-0 bg-gray-100 overflow-hidden">
                  {item.image ? (
                    <img src={item.image} alt={item.name} className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-gray-300">
                      <ImagePlus size={22} />
                    </div>
                  )}
                </div>

                {/* Info */}
                <div className="flex-1 p-3 min-w-0">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold text-gray-900 text-sm leading-tight truncate">{item.name}</p>
                      {item.description && (
                        <p className="text-gray-400 text-xs mt-0.5 line-clamp-2">{item.description}</p>
                      )}
                    </div>
                    <p className="font-extrabold text-[#123524] text-sm shrink-0">${item.price.toFixed(2)}</p>
                  </div>

                  <div className="flex items-center gap-2 mt-2">
                    {/* Toggle availability */}
                    <button onClick={() => handleToggle(item)} className="flex items-center gap-1 text-xs font-semibold text-gray-500 hover:text-gray-700 transition-colors">
                      {item.isAvailable
                        ? <ToggleRight size={16} className="text-green-500" />
                        : <ToggleLeft size={16} className="text-gray-400" />}
                      {item.isAvailable ? 'Available' : 'Unavailable'}
                    </button>
                    <div className="flex-1" />
                    <button
                      onClick={() => openEdit(item)}
                      className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400 hover:text-[#123524] transition-colors"
                    >
                      <Pencil size={14} />
                    </button>
                    <button
                      onClick={() => handleDelete(item)}
                      className="p-1.5 rounded-lg hover:bg-red-50 text-gray-400 hover:text-red-500 transition-colors"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-sm">
          <div className="bg-white w-full max-w-lg rounded-t-3xl p-6 pb-10 shadow-2xl">
            {/* Modal header */}
            <div className="flex items-center justify-between mb-5">
              <h2 className="font-extrabold text-gray-900 text-lg">
                {editItem ? 'Edit Item' : 'New Item'}
              </h2>
              <button onClick={closeModal} className="p-2 rounded-xl hover:bg-gray-100 text-gray-400 transition-colors">
                <X size={20} />
              </button>
            </div>

            {/* Image preview + upload */}
            <div className="mb-4">
              <div
                className="relative w-full h-36 rounded-2xl bg-gray-100 overflow-hidden flex items-center justify-center cursor-pointer hover:bg-gray-200 transition-colors border-2 border-dashed border-gray-200"
                onClick={() => fileRef.current?.click()}
              >
                {form.image ? (
                  <img src={form.image} alt="Preview" className="w-full h-full object-cover" />
                ) : (
                  <div className="flex flex-col items-center gap-2 text-gray-400">
                    <ImagePlus size={28} />
                    <span className="text-sm font-medium">Click to upload image</span>
                  </div>
                )}
                {uploading && (
                  <div className="absolute inset-0 bg-white/70 flex items-center justify-center">
                    <Loader size={20} className="animate-spin text-[#123524]" />
                  </div>
                )}
              </div>
              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={handleImageUpload}
              />
              {form.image && (
                <button
                  onClick={() => setForm(f => ({ ...f, image: '' }))}
                  className="mt-1.5 text-xs text-red-400 hover:text-red-600 transition-colors"
                >
                  Remove image
                </button>
              )}
            </div>

            {/* Name */}
            <div className="mb-3">
              <label className="block text-xs font-bold text-gray-500 mb-1 uppercase tracking-wider">Name *</label>
              <input
                type="text"
                value={form.name}
                onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                placeholder="e.g. Grilled Salmon"
                className="w-full border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#123524]/30 focus:border-[#123524]"
              />
            </div>

            {/* Description */}
            <div className="mb-3">
              <label className="block text-xs font-bold text-gray-500 mb-1 uppercase tracking-wider">Description</label>
              <textarea
                value={form.description}
                onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
                placeholder="Short description..."
                rows={2}
                className="w-full border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#123524]/30 focus:border-[#123524] resize-none"
              />
            </div>

            {/* Price */}
            <div className="mb-3">
              <label className="block text-xs font-bold text-gray-500 mb-1 uppercase tracking-wider">Price (USD) *</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={form.price}
                onChange={e => setForm(f => ({ ...f, price: e.target.value }))}
                placeholder="0.00"
                className="w-full border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#123524]/30 focus:border-[#123524]"
              />
            </div>

            {/* Availability */}
            <div className="flex items-center gap-3 mb-5 p-3 bg-gray-50 rounded-xl">
              <button
                onClick={() => setForm(f => ({ ...f, isAvailable: !f.isAvailable }))}
                className="flex items-center gap-2 font-semibold text-sm text-gray-700"
              >
                {form.isAvailable
                  ? <ToggleRight size={22} className="text-green-500" />
                  : <ToggleLeft size={22} className="text-gray-400" />}
                {form.isAvailable ? 'Available on menu' : 'Unavailable (hidden)'}
              </button>
            </div>

            {formError && (
              <p className="text-red-500 text-sm mb-4">{formError}</p>
            )}

            {/* Actions */}
            <div className="flex gap-3">
              <button
                onClick={closeModal}
                className="flex-1 py-3 rounded-xl border border-gray-200 text-gray-700 font-bold text-sm hover:bg-gray-50 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleSave}
                disabled={saving || uploading}
                className="flex-1 py-3 rounded-xl bg-[#123524] text-white font-bold text-sm hover:bg-[#1a4a30] transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {saving ? <Loader size={16} className="animate-spin" /> : null}
                {editItem ? 'Save Changes' : 'Create Item'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default BizMenu;

import { useState, useRef, type ChangeEvent, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import {
  Store, FileImage, ChefHat, AlignLeft, ArrowRight, Loader, CheckCircle, X, Upload,
  Phone, MapPin, Clock, Mail, ChevronDown, ChevronUp,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { API_CONFIG } from '../../types';

const CATEGORY_OPTIONS = [
  'Japanese', 'Italian', 'Thai', 'Mexican', 'American', 'Chinese',
  'Indian', 'French', 'Mediterranean', 'Korean', 'Vietnamese', 'Other',
];

export default function BizOnboarding() {
  const { token, refreshUser } = useAuth();
  const navigate = useNavigate();

  // Required fields
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [openTime, setOpenTime] = useState('11:00');
  const [closeTime, setCloseTime] = useState('22:00');

  // Optional fields
  const [description, setDescription] = useState('');
  const [email, setEmail] = useState('');
  const [showOptional, setShowOptional] = useState(false);

  // Image state
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreview, setCoverPreview] = useState<string | null>(null);

  // Submit state
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const imageInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);

  const handleImageChange = (e: ChangeEvent<HTMLInputElement>, type: 'image' | 'cover') => {
    const file = e.target.files?.[0];
    if (!file) return;
    const preview = URL.createObjectURL(file);
    if (type === 'image') { setImageFile(file); setImagePreview(preview); }
    else { setCoverFile(file); setCoverPreview(preview); }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) { setError('Restaurant name is required'); return; }
    if (!category) { setError('Please select a category'); return; }
    if (!phone.trim()) { setError('Phone number is required'); return; }
    if (!address.trim()) { setError('Address is required'); return; }

    setSaving(true);
    setError(null);

    try {
      const formData = new FormData();
      formData.append('name', name.trim());
      formData.append('category', category);
      formData.append('phone', phone.trim());
      formData.append('address', address.trim());
      formData.append('openTime', openTime);
      formData.append('closeTime', closeTime);
      formData.append('description', description.trim());
      if (email.trim()) formData.append('email', email.trim());
      if (imageFile) formData.append('image', imageFile);
      if (coverFile) formData.append('coverImage', coverFile);

      const res = await fetch(
        API_CONFIG.BASE_URL + API_CONFIG.ENDPOINTS.RESTAURANTS_CREATE,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
          body: formData,
        }
      );

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error ?? 'Failed to create restaurant');
      }

      await refreshUser();
      navigate('/biz/dashboard', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#fcfbf9]">
      {/* Header */}
      <div className="bg-[#123524] text-white p-6 pb-10 relative overflow-hidden">
        <div className="absolute top-[-20%] right-[-10%] w-64 h-64 bg-white/5 rounded-full blur-3xl" />
        <div className="absolute bottom-[-10%] left-[-10%] w-48 h-48 bg-[#22c55e]/10 rounded-full blur-2xl" />
        <div className="relative z-10">
          <div className="flex items-center gap-3 mb-2">
            <div className="w-10 h-10 bg-white/20 rounded-2xl flex items-center justify-center">
              <Store size={20} />
            </div>
            <div>
              <h1 className="text-xl font-extrabold">Set Up Your Restaurant</h1>
              <p className="text-white/60 text-xs">Enter the essentials — update anything later from your profile</p>
            </div>
          </div>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="px-5 pt-6 pb-12 space-y-5">

        {/* Essential card */}
        <div className="bg-white rounded-3xl shadow-[0_4px_24px_rgba(0,0,0,0.06)] border border-gray-100 p-6 space-y-5">
          <p className="text-xs font-bold text-gray-400 uppercase tracking-widest">Required</p>

          {/* Name */}
          <div>
            <label className="block text-xs font-bold text-gray-500 uppercase tracking-wide mb-1.5">
              Restaurant Name <span className="text-red-500">*</span>
            </label>
            <div className="flex items-center gap-3 bg-gray-50 rounded-2xl px-4 py-3 border border-gray-200 focus-within:border-[#123524] focus-within:ring-2 focus-within:ring-[#123524]/10 transition-all">
              <Store size={16} className="text-gray-400 shrink-0" />
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Sakura Sushi Bar"
                className="flex-1 bg-transparent text-sm font-medium text-gray-900 outline-none placeholder:text-gray-400"
                required
              />
            </div>
          </div>

          {/* Category */}
          <div>
            <label className="block text-xs font-bold text-gray-500 uppercase tracking-wide mb-1.5">
              Category <span className="text-red-500">*</span>
            </label>
            <div className="flex items-center gap-3 bg-gray-50 rounded-2xl px-4 py-3 border border-gray-200 focus-within:border-[#123524] focus-within:ring-2 focus-within:ring-[#123524]/10 transition-all">
              <ChefHat size={16} className="text-gray-400 shrink-0" />
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="flex-1 bg-transparent text-sm font-medium text-gray-900 outline-none"
                required
              >
                <option value="" disabled>Select category...</option>
                {CATEGORY_OPTIONS.map(c => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Phone */}
          <div>
            <label className="block text-xs font-bold text-gray-500 uppercase tracking-wide mb-1.5">
              Phone Number <span className="text-red-500">*</span>
            </label>
            <div className="flex items-center gap-3 bg-gray-50 rounded-2xl px-4 py-3 border border-gray-200 focus-within:border-[#123524] focus-within:ring-2 focus-within:ring-[#123524]/10 transition-all">
              <Phone size={16} className="text-gray-400 shrink-0" />
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="e.g. 02-123-4567"
                className="flex-1 bg-transparent text-sm font-medium text-gray-900 outline-none placeholder:text-gray-400"
                required
              />
            </div>
          </div>

          {/* Address */}
          <div>
            <label className="block text-xs font-bold text-gray-500 uppercase tracking-wide mb-1.5">
              Address <span className="text-red-500">*</span>
            </label>
            <div className="flex items-start gap-3 bg-gray-50 rounded-2xl px-4 py-3 border border-gray-200 focus-within:border-[#123524] focus-within:ring-2 focus-within:ring-[#123524]/10 transition-all">
              <MapPin size={16} className="text-gray-400 shrink-0 mt-0.5" />
              <textarea
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Street, district, city..."
                rows={2}
                className="flex-1 bg-transparent text-sm font-medium text-gray-900 outline-none placeholder:text-gray-400 resize-none"
                required
              />
            </div>
          </div>

          {/* Opening hours */}
          <div>
            <label className="block text-xs font-bold text-gray-500 uppercase tracking-wide mb-1.5">
              Opening Hours <span className="text-red-500">*</span>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <div className="flex items-center gap-3 bg-gray-50 rounded-2xl px-4 py-3 border border-gray-200 focus-within:border-[#123524] focus-within:ring-2 focus-within:ring-[#123524]/10 transition-all">
                <Clock size={16} className="text-gray-400 shrink-0" />
                <div className="flex-1">
                  <p className="text-[10px] text-gray-400 font-bold uppercase">Open</p>
                  <input
                    type="time"
                    value={openTime}
                    onChange={(e) => setOpenTime(e.target.value)}
                    className="bg-transparent text-sm font-medium text-gray-900 outline-none w-full"
                    required
                  />
                </div>
              </div>
              <div className="flex items-center gap-3 bg-gray-50 rounded-2xl px-4 py-3 border border-gray-200 focus-within:border-[#123524] focus-within:ring-2 focus-within:ring-[#123524]/10 transition-all">
                <Clock size={16} className="text-gray-400 shrink-0" />
                <div className="flex-1">
                  <p className="text-[10px] text-gray-400 font-bold uppercase">Close</p>
                  <input
                    type="time"
                    value={closeTime}
                    onChange={(e) => setCloseTime(e.target.value)}
                    className="bg-transparent text-sm font-medium text-gray-900 outline-none w-full"
                    required
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Optional section */}
        <button
          type="button"
          onClick={() => setShowOptional(v => !v)}
          className="w-full flex items-center justify-between bg-white rounded-2xl border border-gray-100 px-5 py-3 text-sm font-bold text-gray-600 hover:bg-gray-50 transition-colors shadow-[0_2px_8px_rgba(0,0,0,0.03)]"
        >
          <span>Optional Details</span>
          {showOptional ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>

        {showOptional && (
          <div className="bg-white rounded-3xl shadow-[0_4px_24px_rgba(0,0,0,0.06)] border border-gray-100 p-6 space-y-5">

            {/* Cover Image */}
            <div>
              <p className="text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Cover Photo</p>
              <button
                type="button"
                onClick={() => coverInputRef.current?.click()}
                className="w-full h-36 rounded-3xl overflow-hidden border-2 border-dashed border-gray-200 bg-gray-50 flex flex-col items-center justify-center gap-2 text-gray-400 hover:border-[#123524] hover:text-[#123524] transition-colors relative"
              >
                {coverPreview ? (
                  <>
                    <img src={coverPreview} alt="cover" className="absolute inset-0 w-full h-full object-cover rounded-3xl" />
                    <button
                      type="button"
                      onClick={(ev) => { ev.stopPropagation(); setCoverFile(null); setCoverPreview(null); }}
                      className="absolute top-2 right-2 bg-black/50 text-white rounded-full p-1 z-10"
                    >
                      <X size={14} />
                    </button>
                  </>
                ) : (
                  <>
                    <Upload size={22} />
                    <span className="text-xs font-semibold">Upload Cover Photo</span>
                    <span className="text-[10px]">JPG, PNG, WEBP</span>
                  </>
                )}
              </button>
              <input ref={coverInputRef} type="file" accept="image/*" className="hidden" onChange={(e) => handleImageChange(e, 'cover')} />
            </div>

            {/* Logo */}
            <div>
              <p className="text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Restaurant Logo</p>
              <button
                type="button"
                onClick={() => imageInputRef.current?.click()}
                className="w-24 h-24 rounded-3xl overflow-hidden border-2 border-dashed border-gray-200 bg-gray-50 flex flex-col items-center justify-center gap-1 text-gray-400 hover:border-[#123524] hover:text-[#123524] transition-colors relative"
              >
                {imagePreview ? (
                  <>
                    <img src={imagePreview} alt="logo" className="absolute inset-0 w-full h-full object-cover rounded-3xl" />
                    <button
                      type="button"
                      onClick={(ev) => { ev.stopPropagation(); setImageFile(null); setImagePreview(null); }}
                      className="absolute top-1 right-1 bg-black/50 text-white rounded-full p-0.5 z-10"
                    >
                      <X size={12} />
                    </button>
                  </>
                ) : (
                  <>
                    <FileImage size={20} />
                    <span className="text-[10px] font-semibold text-center leading-tight">Upload Logo</span>
                  </>
                )}
              </button>
              <input ref={imageInputRef} type="file" accept="image/*" className="hidden" onChange={(e) => handleImageChange(e, 'image')} />
            </div>

            {/* Email */}
            <div>
              <label className="block text-xs font-bold text-gray-500 uppercase tracking-wide mb-1.5">Email</label>
              <div className="flex items-center gap-3 bg-gray-50 rounded-2xl px-4 py-3 border border-gray-200 focus-within:border-[#123524] focus-within:ring-2 focus-within:ring-[#123524]/10 transition-all">
                <Mail size={16} className="text-gray-400 shrink-0" />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="restaurant@example.com"
                  className="flex-1 bg-transparent text-sm font-medium text-gray-900 outline-none placeholder:text-gray-400"
                />
              </div>
            </div>

            {/* Description */}
            <div>
              <label className="block text-xs font-bold text-gray-500 uppercase tracking-wide mb-1.5">Description</label>
              <div className="flex items-start gap-3 bg-gray-50 rounded-2xl px-4 py-3 border border-gray-200 focus-within:border-[#123524] focus-within:ring-2 focus-within:ring-[#123524]/10 transition-all">
                <AlignLeft size={16} className="text-gray-400 shrink-0 mt-0.5" />
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Tell customers what makes your restaurant special..."
                  rows={3}
                  className="flex-1 bg-transparent text-sm font-medium text-gray-900 outline-none placeholder:text-gray-400 resize-none"
                />
              </div>
            </div>
          </div>
        )}

        {error && (
          <div className="px-4 py-3 bg-red-50 border border-red-200 rounded-2xl">
            <p className="text-red-700 text-sm font-medium">{error}</p>
          </div>
        )}

        <button
          type="submit"
          disabled={saving}
          className="w-full bg-[#123524] text-white font-bold py-4 rounded-2xl flex items-center justify-center gap-2 hover:bg-[#0e2a1c] active:scale-95 transition-all disabled:opacity-60 text-base"
        >
          {saving ? (
            <><Loader size={18} className="animate-spin" /> Creating Restaurant...</>
          ) : (
            <><CheckCircle size={18} /> Complete Setup <ArrowRight size={16} /></>
          )}
        </button>

        <p className="text-center text-xs text-gray-400 pb-4">
          You can update photos and details anytime from your profile.
        </p>
      </form>
    </div>
  );
}

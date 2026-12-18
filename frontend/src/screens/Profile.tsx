import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { AlertCircle, ArrowLeft, Camera, CheckCircle, Loader, LogOut, Mail, MapPin, Phone, Save, Store, User } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { apiGet, apiPut, apiUploadImage } from '../api/client';
import { API_CONFIG, type OwnerRestaurantRecord, type UserProfileRecord } from '../types';

declare global {
  interface Window {
    google?: {
      maps?: {
        places?: {
          Autocomplete: new (
            input: HTMLInputElement,
            options?: Record<string, unknown>,
          ) => {
            addListener: (eventName: string, callback: () => void) => void;
            getPlace: () => {
              formatted_address?: string;
              geometry?: {
                location?: {
                  lat: () => number;
                  lng: () => number;
                };
              };
            };
          };
        };
      };
    };
  }
}

interface AccountForm {
  name: string;
  email: string;
  phone: string;
  avatar: string;
}

const CATEGORY_OPTIONS = [
  'Japanese', 'Italian', 'Thai', 'Mexican', 'American', 'Chinese',
  'Indian', 'French', 'Mediterranean', 'Korean', 'Vietnamese', 'Other',
];

function normalizeImageUrl(value: string | null | undefined): string {
  const source = value?.trim() ?? '';
  if (!source) {
    return '';
  }

  const backendOrigin = new URL(API_CONFIG.BASE_URL).origin;
  const mediaPath = (path: string) => path
    .replace(/^\/+/, '')
    .replace(/^media\/(?:media\/)+/, 'media/');

  if (/^https?:\/\//i.test(source)) {
    const url = new URL(source);
    const isDjangoMediaPath = url.pathname.startsWith('/media/');
    const isFrontendMediaUrl = url.origin === window.location.origin && url.origin !== backendOrigin;

    if (url.origin === backendOrigin && url.pathname.startsWith('/media/media/')) {
      return `${backendOrigin}/${mediaPath(url.pathname)}${url.search}${url.hash}`;
    }
    if (isFrontendMediaUrl && isDjangoMediaPath) {
      return `${backendOrigin}/${mediaPath(url.pathname)}${url.search}${url.hash}`;
    }
    return source;
  }

  return `${backendOrigin}/${mediaPath(source)}`;
}

function ImagePicker({
  label,
  preview,
  onChange,
  rounded = false,
}: {
  label: string;
  preview: string;
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
  rounded?: boolean;
}) {
  return (
    <label className="block">
      <span className="block text-xs font-bold text-gray-500 mb-2 uppercase tracking-wide">{label}</span>
      <div className={`relative overflow-hidden border border-dashed border-gray-300 bg-gray-50 ${rounded ? 'rounded-full w-24 h-24' : 'rounded-3xl h-40'} flex items-center justify-center`}>
        {preview ? (
          <img src={preview} alt={label} className="w-full h-full object-cover" />
        ) : (
          <div className="text-center text-gray-400 px-4">
            <Camera size={18} className="mx-auto mb-2" />
            <p className="text-xs font-semibold">Upload image</p>
          </div>
        )}
        <div className="absolute inset-0 bg-black/30 opacity-0 hover:opacity-100 transition-opacity flex items-center justify-center text-white text-xs font-bold tracking-wide">
          Change
        </div>
      </div>
      <input type="file" accept="image/*" onChange={onChange} className="hidden" />
    </label>
  );
}

function InputField({
  label,
  value,
  onChange,
  placeholder,
  type = 'text',
  icon,
  required = false,
  inputRef,
  disabled = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  type?: string;
  icon?: React.ReactNode;
  required?: boolean;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  disabled?: boolean;
}) {
  return (
    <div>
      <label className="block text-xs font-bold text-gray-500 mb-1.5 uppercase tracking-wide">{label}</label>
      <div className="flex items-center gap-3 bg-gray-50 rounded-2xl px-4 py-3 border border-gray-200 focus-within:border-[#123524] focus-within:ring-2 focus-within:ring-[#123524]/10 transition-all">
        {icon}
        <input
          ref={inputRef}
          type={type}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="flex-1 bg-transparent text-sm font-medium text-gray-900 outline-none placeholder:text-gray-400"
          placeholder={placeholder}
          required={required}
          disabled={disabled}
        />
      </div>
    </div>
  );
}

function TextAreaField({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <div>
      <label className="block text-xs font-bold text-gray-500 mb-1.5 uppercase tracking-wide">{label}</label>
      <textarea
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        rows={4}
        className="w-full bg-gray-50 rounded-2xl px-4 py-3 border border-gray-200 text-sm font-medium text-gray-900 outline-none placeholder:text-gray-400 focus:border-[#123524] focus:ring-2 focus:ring-[#123524]/10 transition-all resize-none"
      />
    </div>
  );
}

function SelectField({
  label,
  value,
  onChange,
  options,
  placeholder,
  required = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: string[];
  placeholder: string;
  required?: boolean;
}) {
  return (
    <div>
      <label className="block text-xs font-bold text-gray-500 mb-1.5 uppercase tracking-wide">{label}</label>
      <div className="flex items-center gap-3 bg-gray-50 rounded-2xl px-4 py-3 border border-gray-200 focus-within:border-[#123524] focus-within:ring-2 focus-within:ring-[#123524]/10 transition-all">
        <select
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="flex-1 bg-transparent text-sm font-medium text-gray-900 outline-none"
          required={required}
        >
          <option value="" disabled>{placeholder}</option>
          {options.map((option) => (
            <option key={option} value={option}>{option}</option>
          ))}
        </select>
      </div>
    </div>
  );
}

interface OwnerRestaurantForm {
  name: string;
  description: string;
  address: string;
  lat: number | null;
  lng: number | null;
  phone: string;
  category: string;
  price_range: string;
  open_time: string;
  close_time: string;
  image: string;
  cover_image: string;
  logo: string;
  images: string[];
  location_complete: boolean;
}

type GoogleMapsStatus = 'idle' | 'loading' | 'ready' | 'error';

const emptyRestaurantForm: OwnerRestaurantForm = {
  name: '',
  description: '',
  address: '',
  lat: null,
  lng: null,
  phone: '',
  category: '',
  price_range: '',
  open_time: '',
  close_time: '',
  image: '',
  cover_image: '',
  logo: '',
  images: [],
  location_complete: false,
};

const GOOGLE_MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;
let googleMapsScriptPromise: Promise<void> | null = null;

function loadGoogleMapsScript() {
  if (window.google?.maps?.places) {
    return Promise.resolve();
  }
  if (!GOOGLE_MAPS_API_KEY) {
    return Promise.reject(new Error('Google Maps API key is missing'));
  }
  if (googleMapsScriptPromise) {
    return googleMapsScriptPromise;
  }

  googleMapsScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.getElementById('google-maps-places-script') as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Failed to load Google Maps')), { once: true });
      return;
    }

    const script = document.createElement('script');
    script.id = 'google-maps-places-script';
    script.src = `https://maps.googleapis.com/maps/api/js?key=${GOOGLE_MAPS_API_KEY}&libraries=places`;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Failed to load Google Maps'));
    document.head.appendChild(script);
  });

  return googleMapsScriptPromise;
}

export default function Profile() {
  const { user, logout, refreshUser } = useAuth();
  const navigate = useNavigate();

  const isOwner = user?.role === 'owner';
  const userRoleRef = useRef(user?.role ?? null);
  const locationInputRef = useRef<HTMLInputElement | null>(null);

  const [accountForm, setAccountForm] = useState<AccountForm>({
    name: '',
    email: '',
    phone: '',
    avatar: '',
  });
  const [restaurantForm, setRestaurantForm] = useState<OwnerRestaurantForm>(emptyRestaurantForm);
  const [profileLoading, setProfileLoading] = useState(true);
  const [restaurantLoading, setRestaurantLoading] = useState(isOwner);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [locationSearch, setLocationSearch] = useState('');
  const [locationError, setLocationError] = useState<string | null>(null);
  const [googleMapsStatus, setGoogleMapsStatus] = useState<GoogleMapsStatus>('idle');

  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    userRoleRef.current = user?.role ?? null;
  }, [user?.role]);

  useEffect(() => {
    let cancelled = false;

    const loadProfile = async () => {
      setProfileLoading(true);
      setRestaurantLoading(userRoleRef.current === 'owner');
      setError(null);
      try {
        const account = await apiGet<UserProfileRecord>(API_CONFIG.ENDPOINTS.USERS_ME, true);
        if (cancelled) {
          return;
        }

        setAccountForm({
          name: account.name ?? '',
          email: account.email ?? '',
          phone: account.phone ?? '',
          avatar: normalizeImageUrl(account.avatar),
        });

        if (account.role === 'owner') {
          let restaurant: OwnerRestaurantRecord;
          try {
            restaurant = await apiGet<OwnerRestaurantRecord>(API_CONFIG.ENDPOINTS.RESTAURANTS_ME, true);
          } catch (restaurantError) {
            if (!account.restaurantId) {
              throw restaurantError;
            }
            restaurant = await apiGet<OwnerRestaurantRecord>(API_CONFIG.ENDPOINTS.RESTAURANTS_DETAIL(account.restaurantId), true);
          }
          if (cancelled) {
            return;
          }
          setRestaurantForm({
            name: restaurant.name ?? '',
            description: restaurant.description ?? '',
            address: restaurant.address ?? '',
            lat: restaurant.lat ?? null,
            lng: restaurant.lng ?? null,
            phone: restaurant.phone ?? '',
            category: restaurant.category ?? '',
            price_range: restaurant.price_range ?? '',
            open_time: restaurant.open_time ?? '',
            close_time: restaurant.close_time ?? '',
            image: normalizeImageUrl(restaurant.image),
            cover_image: normalizeImageUrl(restaurant.cover_image),
            logo: normalizeImageUrl(restaurant.logo),
            images: restaurant.images ?? [],
            location_complete: restaurant.location_complete ?? false,
          });
          setLocationSearch(restaurant.address ?? '');
          setLocationError(
            restaurant.location_complete ? null : 'Location incomplete. You can still edit other fields now and add Google Maps location later.',
          );
        }
      } catch (fetchError) {
        if (!cancelled) {
          setError(fetchError instanceof Error ? fetchError.message : 'Failed to load profile');
        }
      } finally {
        if (!cancelled) {
          setProfileLoading(false);
          setRestaurantLoading(false);
        }
      }
    };

    loadProfile();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (userRoleRef.current !== 'owner' || !locationInputRef.current) {
      return;
    }

    let cancelled = false;
    setGoogleMapsStatus('loading');

    loadGoogleMapsScript()
      .then(() => {
        if (cancelled || !locationInputRef.current || !window.google?.maps?.places) {
          return;
        }

        const autocomplete = new window.google.maps.places.Autocomplete(locationInputRef.current, {
          fields: ['formatted_address', 'geometry'],
          types: ['geocode'],
        });
        autocomplete.addListener('place_changed', () => {
          const place = autocomplete.getPlace();
          const latitude = place.geometry?.location?.lat?.();
          const longitude = place.geometry?.location?.lng?.();
          if (!place.formatted_address || latitude == null || longitude == null) {
            setLocationError('Choose a valid Google Maps result to save the restaurant location.');
            return;
          }

          setRestaurantForm((current) => ({
            ...current,
            address: place.formatted_address ?? '',
            lat: latitude,
            lng: longitude,
            location_complete: true,
          }));
          setLocationSearch(place.formatted_address ?? '');
          setLocationError(null);
        });
        setGoogleMapsStatus('ready');
      })
      .catch((loadError) => {
        if (!cancelled) {
          setGoogleMapsStatus('error');
          setLocationError(loadError instanceof Error ? loadError.message : 'Google Maps could not be loaded');
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const avatarPreview = useMemo(
    () => (avatarFile ? URL.createObjectURL(avatarFile) : normalizeImageUrl(accountForm.avatar)),
    [accountForm.avatar, avatarFile],
  );
  const imagePreview = useMemo(
    () => (imageFile ? URL.createObjectURL(imageFile) : normalizeImageUrl(restaurantForm.image || restaurantForm.cover_image)),
    [imageFile, restaurantForm.cover_image, restaurantForm.image],
  );
  const logoPreview = useMemo(
    () => (logoFile ? URL.createObjectURL(logoFile) : normalizeImageUrl(restaurantForm.logo)),
    [logoFile, restaurantForm.logo],
  );
  const coverPreview = useMemo(
    () => (coverFile ? URL.createObjectURL(coverFile) : normalizeImageUrl(restaurantForm.cover_image)),
    [coverFile, restaurantForm.cover_image],
  );

  useEffect(() => () => {
    if (avatarFile) {
      URL.revokeObjectURL(avatarPreview);
    }
    if (imageFile) {
      URL.revokeObjectURL(imagePreview);
    }
    if (logoFile) {
      URL.revokeObjectURL(logoPreview);
    }
    if (coverFile) {
      URL.revokeObjectURL(coverPreview);
    }
  }, [avatarFile, avatarPreview, coverFile, coverPreview, imageFile, imagePreview, logoFile, logoPreview]);

  const updateAccountField = (field: keyof AccountForm, value: string) => {
    setAccountForm((current) => ({ ...current, [field]: value }));
  };

  const updateRestaurantField = (field: keyof OwnerRestaurantForm, value: string) => {
    setRestaurantForm((current) => ({ ...current, [field]: value }));
  };

  const handleImageSelection = (
    event: ChangeEvent<HTMLInputElement>,
    kind: 'avatar' | 'image' | 'logo' | 'cover',
  ) => {
    const file = event.target.files?.[0] ?? null;
    if (!file) {
      return;
    }

    if (kind === 'avatar') {
      setAvatarFile(file);
      return;
    }
    if (kind === 'image') {
      setImageFile(file);
      return;
    }
    if (kind === 'logo') {
      setLogoFile(file);
      return;
    }
    setCoverFile(file);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSuccess(false);

    try {
      if (!accountForm.name.trim()) {
        throw new Error('Name is required');
      }
      if (!accountForm.email.trim()) {
        throw new Error('Email is required');
      }

      let avatarUrl = normalizeImageUrl(accountForm.avatar);
      let imageUrl = normalizeImageUrl(restaurantForm.image);
      let logoUrl = normalizeImageUrl(restaurantForm.logo);
      let coverUrl = normalizeImageUrl(restaurantForm.cover_image);
      if (avatarFile) {
        const upload = await apiUploadImage(API_CONFIG.ENDPOINTS.UPLOAD_IMAGE, avatarFile);
        avatarUrl = normalizeImageUrl(upload.url);
      }

      if (imageFile) {
        const upload = await apiUploadImage(API_CONFIG.ENDPOINTS.UPLOAD_IMAGE, imageFile);
        imageUrl = normalizeImageUrl(upload.url);
      }

      if (logoFile) {
        const upload = await apiUploadImage(API_CONFIG.ENDPOINTS.UPLOAD_IMAGE, logoFile);
        logoUrl = normalizeImageUrl(upload.url);
      }

      if (coverFile) {
        const upload = await apiUploadImage(API_CONFIG.ENDPOINTS.UPLOAD_IMAGE, coverFile);
        coverUrl = normalizeImageUrl(upload.url);
      }

      await apiPut(API_CONFIG.ENDPOINTS.USERS_UPDATE, {
        name: accountForm.name.trim(),
        email: accountForm.email.trim(),
        phone: accountForm.phone.trim(),
        avatar: avatarUrl,
      }, true);

      if (isOwner) {
        if (!restaurantForm.name.trim()) {
          throw new Error('Restaurant name is required');
        }
        if (!restaurantForm.category.trim()) {
          throw new Error('Category is required');
        }

        await apiPut(API_CONFIG.ENDPOINTS.RESTAURANTS_UPDATE, {
          name: restaurantForm.name.trim(),
          description: restaurantForm.description.trim(),
          address: restaurantForm.address.trim(),
          lat: restaurantForm.lat,
          lng: restaurantForm.lng,
          phone: restaurantForm.phone.trim(),
          category: restaurantForm.category.trim(),
          price_range: restaurantForm.price_range.trim(),
          open_time: restaurantForm.open_time || null,
          close_time: restaurantForm.close_time || null,
          image: imageUrl,
          cover_image: coverUrl,
          logo: logoUrl,
        }, true);
      }

      await refreshUser();
      updateAccountField('avatar', avatarUrl);
      if (isOwner) {
        setRestaurantForm((current) => ({
          ...current,
          image: imageUrl,
          cover_image: coverUrl,
          logo: logoUrl,
          location_complete: Boolean(current.address && current.lat != null && current.lng != null),
        }));
      }
      setAvatarFile(null);
      setImageFile(null);
      setLogoFile(null);
      setCoverFile(null);
      setLocationError(null);

      setSuccess(true);
      setTimeout(() => setSuccess(false), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed');
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = () => {
    logout();
    navigate(isOwner ? '/biz/login' : '/login');
  };

  const initials = (accountForm.name ?? user?.name ?? 'U')
    .split(' ')
    .map((w) => w[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);

  if (profileLoading) {
    return (
      <div className="min-h-screen bg-[#fcfbf9] flex items-center justify-center">
        <div className="flex items-center gap-3 text-[#123524] font-semibold">
          <Loader size={20} className="animate-spin" /> Loading profile...
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#fcfbf9]">
      {/* Header */}
      <div className={`${isOwner ? 'bg-[#123524]' : 'bg-[#123524]'} text-white p-6 pb-20 rounded-b-[2.5rem] relative overflow-hidden`}>
        <div className="absolute top-[-20%] right-[-10%] w-64 h-64 bg-white/5 rounded-full blur-3xl" />
        <div className="absolute bottom-[-10%] left-[-10%] w-48 h-48 bg-[#22c55e]/10 rounded-full blur-2xl" />

        <div className="relative z-10 flex items-center justify-between mb-8">
          <button
            onClick={() => navigate(-1)}
            className="bg-white/10 p-2.5 rounded-xl hover:bg-white/20 border border-white/10 transition-colors"
          >
            <ArrowLeft size={20} />
          </button>
          <h1 className="text-lg font-bold">Profile</h1>
          <div className="w-10" />
        </div>

        {/* Avatar */}
        <div className="relative z-10 flex flex-col items-center">
          {avatarPreview ? (
            <img src={avatarPreview} alt={accountForm.name || 'Profile'} className="w-20 h-20 rounded-full border-2 border-white/30 object-cover backdrop-blur-sm mb-3" />
          ) : (
            <div className="w-20 h-20 rounded-full bg-white/20 border-2 border-white/30 flex items-center justify-center text-2xl font-extrabold backdrop-blur-sm mb-3">
              {initials}
            </div>
          )}
          <p className="text-white font-bold text-lg">{accountForm.name || '—'}</p>
          <p className="text-white/60 text-sm">{accountForm.email}</p>
          <span className={`mt-2 text-[10px] font-bold uppercase tracking-widest px-3 py-1 rounded-full ${isOwner ? 'bg-yellow-400/20 text-yellow-300 border border-yellow-400/30' : 'bg-[#22c55e]/20 text-[#22c55e] border border-[#22c55e]/30'}`}>
            {isOwner ? 'Business Owner' : 'Customer'}
          </span>
        </div>
      </div>

      {/* Form card */}
      <div className="px-5 -mt-8 relative z-20 pb-10">
        <form onSubmit={handleSave} className="bg-white rounded-3xl shadow-[0_4px_24px_rgba(0,0,0,0.06)] border border-gray-100 p-6 mb-4">
          <h2 className="text-sm font-bold text-gray-500 uppercase tracking-widest mb-5">Account</h2>

          <div className="mb-6 flex justify-center">
            <ImagePicker label="Avatar" preview={avatarPreview} onChange={(event) => handleImageSelection(event, 'avatar')} rounded />
          </div>

          <div className="grid grid-cols-1 gap-4 mb-6">
            <InputField
              label="Name"
              value={accountForm.name}
              onChange={(value) => updateAccountField('name', value)}
              placeholder="Your display name"
              icon={<User size={16} className="text-gray-400 shrink-0" />}
              required
            />
            <InputField
              label="Email"
              value={accountForm.email}
              onChange={(value) => updateAccountField('email', value)}
              placeholder="you@example.com"
              type="email"
              icon={<Mail size={16} className="text-gray-400 shrink-0" />}
              required
            />
            {!isOwner && (
              <InputField
                label="Phone"
                value={accountForm.phone}
                onChange={(value) => updateAccountField('phone', value)}
                placeholder="+1 (555) 000-0000"
                type="tel"
                icon={<Phone size={16} className="text-gray-400 shrink-0" />}
              />
            )}
          </div>

          {isOwner && (
            <div className="border-t border-gray-100 pt-6 mb-6">
              <div className="flex items-center justify-between mb-5">
                <h2 className="text-sm font-bold text-gray-500 uppercase tracking-widest">Restaurant</h2>
                {restaurantLoading && <span className="text-xs font-semibold text-gray-400">Loading...</span>}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
                <ImagePicker label="Main Image" preview={imagePreview} onChange={(event) => handleImageSelection(event, 'image')} />
                <ImagePicker label="Logo" preview={logoPreview} onChange={(event) => handleImageSelection(event, 'logo')} rounded />
                <ImagePicker label="Cover Image" preview={coverPreview} onChange={(event) => handleImageSelection(event, 'cover')} />
              </div>

              <p className="text-xs text-gray-500 mb-6">
                Current restaurant images appear directly in the upload boxes above. Replace only the ones you want to change.
              </p>

              <div className="grid grid-cols-1 gap-4 mb-4">
                <InputField
                  label="Restaurant Name"
                  value={restaurantForm.name}
                  onChange={(value) => updateRestaurantField('name', value)}
                  placeholder="Restaurant name"
                  icon={<Store size={16} className="text-gray-400 shrink-0" />}
                  required
                />
                <TextAreaField
                  label="Description"
                  value={restaurantForm.description}
                  onChange={(value) => updateRestaurantField('description', value)}
                  placeholder="Tell customers what makes this place worth booking"
                />
                <div>
                  <label className="block text-xs font-bold text-gray-500 mb-1.5 uppercase tracking-wide">Restaurant Location</label>
                  <div className="flex items-center gap-3 bg-gray-50 rounded-2xl px-4 py-3 border border-gray-200 focus-within:border-[#123524] focus-within:ring-2 focus-within:ring-[#123524]/10 transition-all">
                    <MapPin size={16} className="text-gray-400 shrink-0" />
                    <input
                      ref={locationInputRef}
                      type="text"
                      value={locationSearch}
                      onChange={(value) => {
                        const nextValue = value.target.value;
                        setLocationSearch(nextValue);
                        if (nextValue !== restaurantForm.address) {
                          setLocationError('Select a Google Maps suggestion to save a verified address.');
                        }
                      }}
                      placeholder={googleMapsStatus === 'error' ? 'Google Maps unavailable' : 'Search location on Google Maps'}
                      className="flex-1 bg-transparent text-sm font-medium text-gray-900 outline-none placeholder:text-gray-400"
                      disabled={googleMapsStatus === 'loading' || googleMapsStatus === 'error'}
                    />
                    {googleMapsStatus === 'loading' && <Loader size={16} className="animate-spin text-gray-400" />}
                  </div>
                  <p className="text-xs text-gray-500 mt-2">Choose a Google Maps result to save formatted address and coordinates.</p>
                </div>
                {(locationError || !restaurantForm.location_complete) && (
                  <div className="px-4 py-3 bg-amber-50 border border-amber-200 rounded-2xl text-amber-800 text-sm flex items-start gap-2">
                    <AlertCircle size={16} className="mt-0.5 shrink-0" />
                    <span>{locationError || 'Location incomplete. Customers will still see the restaurant, and you can add the verified Google Maps location anytime.'}</span>
                  </div>
                )}
                {restaurantForm.address && (
                  <div className="rounded-3xl overflow-hidden border border-gray-200 bg-gray-50">
                    <div className="px-4 py-3 border-b border-gray-200 bg-white/70">
                      <p className="text-sm font-semibold text-gray-900">{restaurantForm.address}</p>
                      <p className="text-xs text-gray-500 mt-1">
                        {restaurantForm.lat != null && restaurantForm.lng != null
                          ? `${restaurantForm.lat.toFixed(6)}, ${restaurantForm.lng.toFixed(6)}`
                          : 'Coordinates unavailable'}
                      </p>
                    </div>
                    {restaurantForm.lat != null && restaurantForm.lng != null ? (
                      <div className="relative h-56">
                        <iframe
                          title="Restaurant map preview"
                          src={`https://www.google.com/maps?q=${restaurantForm.lat},${restaurantForm.lng}&z=15&output=embed`}
                          className="w-full h-full border-0"
                          loading="lazy"
                          referrerPolicy="no-referrer-when-downgrade"
                        />
                        <div className="absolute top-3 left-3 bg-[#123524] text-white rounded-full px-3 py-1 text-xs font-bold inline-flex items-center gap-1.5">
                          <MapPin size={12} /> Verified location
                        </div>
                      </div>
                    ) : (
                      <div className="h-40 flex items-center justify-center text-sm text-gray-400">Select a Google Maps location to preview the map.</div>
                    )}
                  </div>
                )}
                <InputField
                  label="Phone"
                  value={restaurantForm.phone}
                  onChange={(value) => updateRestaurantField('phone', value)}
                  placeholder="Restaurant phone"
                  type="tel"
                  icon={<Phone size={16} className="text-gray-400 shrink-0" />}
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                <SelectField
                  label="Category"
                  value={restaurantForm.category}
                  onChange={(value) => updateRestaurantField('category', value)}
                  options={CATEGORY_OPTIONS}
                  placeholder="Select category..."
                  required
                />
                <InputField
                  label="Price Range"
                  value={restaurantForm.price_range}
                  onChange={(value) => updateRestaurantField('price_range', value)}
                  placeholder="$$"
                />
                <InputField
                  label="Open Time"
                  value={restaurantForm.open_time}
                  onChange={(value) => updateRestaurantField('open_time', value)}
                  placeholder="09:00"
                  type="time"
                />
                <InputField
                  label="Close Time"
                  value={restaurantForm.close_time}
                  onChange={(value) => updateRestaurantField('close_time', value)}
                  placeholder="22:00"
                  type="time"
                />
              </div>
            </div>
          )}

          {error && (
            <div className="mb-4 px-4 py-3 bg-red-50 border border-red-200 rounded-2xl">
              <p className="text-red-700 text-sm font-medium">{error}</p>
            </div>
          )}

          {success && (
            <div className="mb-4 px-4 py-3 bg-green-50 border border-green-200 rounded-2xl flex items-center gap-2">
              <CheckCircle size={16} className="text-green-600" />
              <p className="text-green-700 text-sm font-medium">Profile updated!</p>
            </div>
          )}

          <button
            type="submit"
            disabled={saving || restaurantLoading}
            className="w-full bg-[#123524] text-white font-bold py-3.5 rounded-2xl flex items-center justify-center gap-2 hover:bg-[#0e2a1c] active:scale-95 transition-all disabled:opacity-60"
          >
            {saving ? (
              <><Loader size={16} className="animate-spin" /> Saving...</>
            ) : (
              <><Save size={16} /> Save Changes</>
            )}
          </button>
        </form>

        {/* Logout card */}
        <div className="bg-white rounded-3xl shadow-[0_4px_24px_rgba(0,0,0,0.06)] border border-gray-100 p-6">
          <h2 className="text-sm font-bold text-gray-500 uppercase tracking-widest mb-4">Account</h2>
          <button
            onClick={handleLogout}
            className="w-full flex items-center gap-3 px-4 py-3.5 bg-red-50 border border-red-100 rounded-2xl text-red-600 font-bold hover:bg-red-100 active:scale-95 transition-all"
          >
            <LogOut size={18} />
            Sign Out
          </button>
        </div>
      </div>
    </div>
  );
}

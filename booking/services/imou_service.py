# services/imou_service.py
import hashlib
import time
import random
from django.core.cache import cache
from django.conf import settings
import requests
from typing import Optional, Dict

class ImouService:
    """
    Imou API Service for camera stream management
    Imou API Doc: https://open.imou.com/apis
    """
    
    APP_ID = settings.IMOU_APP_ID
    APP_SECRET = settings.IMOU_APP_SECRET
    API_BASE = "https://open.imou.com"
    
    @classmethod
    def _generate_sign(cls, app_id: str, time_stamp: int, nonce: str, app_secret: str) -> str:
        """
        Generate MD5 signature for Imou API
        ✅ Correct format: appId + time + nonce + appSecret
        """
        sign_str = f"{app_id}{time_stamp}{nonce}{app_secret}"
        return hashlib.md5(sign_str.encode('utf-8')).hexdigest()
    
    @classmethod
    def _get_access_token(cls) -> Optional[str]:
        """
        Get access token with cache (cache for 5 minutes, refresh at 4.5 min)
        """
        cache_key = "imou_access_token"
        token = cache.get(cache_key)
        
        if token:
            return token
        
        # Request new token
        cur_time = int(time.time())
        nonce = str(random.randint(100000, 999999))
        sign = cls._generate_sign(cls.APP_ID, cur_time, nonce, cls.APP_SECRET)
        
        payload = {
            "appId": cls.APP_ID,
            "time": cur_time,
            "nonce": nonce,
            "sign": sign,
        }
        
        try:
            response = requests.post(
                f"{cls.API_BASE}/api/v3/token",
                json=payload,
                timeout=10
            )
            
            if response.status_code == 200:
                data = response.json()
                if data.get("code") == 0:
                    token = data.get("data", {}).get("accessToken")
                    if token:
                        # Cache for 5 minutes (300 seconds)
                        cache.set(cache_key, token, timeout=270)  # 4.5 minutes buffer
                        return token
            
            print(f"Failed to get Imou token: {response.text}")
            return None
            
        except Exception as e:
            print(f"Imou token error: {str(e)}")
            return None
    
    @classmethod
    def get_device_stream_url(cls, device_id: str, protocol: str = "hls") -> Optional[str]:
        """
        Get HLS/RTMP stream URL for specific device
        
        Args:
            device_id: Imou device ID
            protocol: 'hls' or 'rtmp'
        
        Returns:
            Stream URL or None
        """
        cache_key = f"imou_stream_{device_id}_{protocol}"
        cached_url = cache.get(cache_key)
        
        if cached_url:
            return cached_url
        
        # Get access token first
        token = cls._get_access_token()
        if not token:
            return None
        
        # Generate new sign for this request
        cur_time = int(time.time())
        nonce = str(random.randint(100000, 999999))
        sign = cls._generate_sign(cls.APP_ID, cur_time, nonce, cls.APP_SECRET)
        
        payload = {
            "appId": cls.APP_ID,
            "time": cur_time,
            "nonce": nonce,
            "sign": sign,
            "accessToken": token,
            "deviceId": device_id,
            "protocol": protocol,  # 'hls', 'rtmp', 'flv'
            "type": 0,  # 0 = live stream
        }
        
        try:
            response = requests.post(
                f"{cls.API_BASE}/api/v3/live/stream/start",
                json=payload,
                timeout=15
            )
            
            if response.status_code == 200:
                data = response.json()
                if data.get("code") == 0:
                    stream_url = data.get("data", {}).get("url")
                    if stream_url:
                        # Cache for 5 minutes (stream URL expires)
                        cache.set(cache_key, stream_url, timeout=240)  # 4 minutes buffer
                        return stream_url
            
            print(f"Failed to get stream URL: {response.text}")
            return None
            
        except Exception as e:
            print(f"Stream URL error: {str(e)}")
            return None
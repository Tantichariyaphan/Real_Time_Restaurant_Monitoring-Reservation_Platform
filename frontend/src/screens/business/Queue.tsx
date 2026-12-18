import { Users, Clock, AlertCircle } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { useAuth } from '../../contexts/AuthContext';

const BizQueue = () => {
  const { user } = useAuth();
  const restaurantName = user?.restaurantName ?? 'Your restaurant';

  return (
    <>
      <div className="bg-white border-b border-gray-100 flex items-center justify-between p-4 sticky top-0 z-50">
        <h1 className="font-bold text-2xl text-gray-900">Live Queue</h1>
        <div className="bg-gray-50 text-gray-600 px-3 py-1.5 rounded-full text-xs font-bold flex items-center gap-1 border border-gray-200">
          <Clock size={12} /> Pending Integration
        </div>
      </div>

      <div className="p-6">
        <div className="grid grid-cols-2 gap-4 mb-6">
          <div className="bg-gray-50 rounded-2xl p-4 border border-gray-100">
            <div className="bg-white w-8 h-8 rounded-full flex items-center justify-center text-gray-500 mb-2 shadow-sm">
              <Users size={16} />
            </div>
            <p className="text-gray-500 text-xs font-bold mb-0.5">In Queue</p>
            <p className="text-xl font-bold text-gray-900">0 Parties</p>
          </div>
          <div className="bg-gray-50 rounded-2xl p-4 border border-gray-100">
            <div className="bg-white w-8 h-8 rounded-full flex items-center justify-center text-gray-500 mb-2 shadow-sm">
              <Clock size={16} />
            </div>
            <p className="text-gray-500 text-xs font-bold mb-0.5">Est. Wait</p>
            <p className="text-xl font-bold text-gray-900">N/A</p>
          </div>
        </div>

        <div className="space-y-4 pb-24">
          <h2 className="font-bold text-lg text-gray-900 mb-2 flex items-center gap-2">Queue Status</h2>

          <div className="bg-white rounded-3xl p-6 border border-gray-100 shadow-sm">
            <div className="flex items-start gap-3 mb-4">
              <div className="bg-amber-50 text-amber-600 p-2 rounded-xl">
                <AlertCircle size={18} />
              </div>
              <div>
                <h3 className="font-bold text-gray-900">Live queue not configured</h3>
                <p className="text-sm text-gray-500 mt-1">
                  {restaurantName} does not currently expose a queue API. This screen is using backend-only data and will remain empty until queue endpoints are implemented.
                </p>
              </div>
            </div>

            <Button fullWidth variant="outline" className="h-11 border-gray-200">
              Refresh Status
            </Button>
          </div>
        </div>
      </div>
    </>
  );
};

export default BizQueue;

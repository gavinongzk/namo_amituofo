import React from 'react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Loader2, QrCode, RefreshCw, Download, FileSpreadsheet, ChevronDown, Zap, Search } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface AttendanceHeaderImprovedProps {
  queueNumber: string;
  onQueueNumberChange: (value: string) => void;
  onQueueNumberSubmit: () => void;
  message: string;
  showScanner: boolean;
  onToggleScanner: () => void;
  onRefresh: () => void;
  onDownloadCsv?: () => void;
  onExportToSheets?: () => void;
  isExporting?: boolean;
  isSuperAdmin: boolean;
  fastAttendanceMode: boolean;
  onToggleFastAttendanceMode: () => void;
}

const AttendanceHeaderImproved: React.FC<AttendanceHeaderImprovedProps> = ({
  queueNumber,
  onQueueNumberChange,
  onQueueNumberSubmit,
  message,
  showScanner,
  onToggleScanner,
  onRefresh,
  onDownloadCsv,
  onExportToSheets,
  isExporting = false,
  isSuperAdmin,
  fastAttendanceMode,
  onToggleFastAttendanceMode
}) => {


  return (
    <div className="bg-white p-6 rounded-lg shadow-sm border mb-6">
      <div className="mb-5 flex flex-wrap gap-2">
        <Button type="button" onClick={onToggleScanner} aria-expanded={showScanner} className="min-h-11 gap-2 bg-primary-700 hover:bg-primary-800">
          <QrCode aria-hidden="true" className="h-4 w-4" />
          {showScanner ? '关闭扫描 / Close scanner' : '扫描二维码 / Scan QR'}
        </Button>
        <Button type="button" variant="outline" className="min-h-11 gap-2"
          onClick={() => document.getElementById('attendance-search')?.focus()}>
          <Search aria-hidden="true" className="h-4 w-4" />
          查找参加者 / Find attendee
        </Button>
      </div>
      {/* Primary Action - Queue Number Input */}
      <div className="mb-6">
        <label htmlFor="attendance-queue" className="block text-sm font-medium text-grey-700 mb-3">
          排队号码 / Queue number
        </label>
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="flex-1 max-w-md">
            <Input
              id="attendance-queue"
              placeholder="Enter Queue Number 输入排队号码"
              value={queueNumber}
              onChange={(e) => onQueueNumberChange(e.target.value)}
              className="min-h-11 border-primary-200"
              onKeyDown={(e) => e.key === 'Enter' && onQueueNumberSubmit()}
            />
          </div>
          <Button 
            onClick={onQueueNumberSubmit} 
            className="min-h-11 border-primary-200 font-semibold"
            variant="outline"
          >
            Mark Attendance 标记出席
          </Button>
        </div>
        
        {/* Message display with better styling */}
        {message && (
          <div className="mt-3 p-3 bg-blue-50 border-l-4 border-blue-400 rounded-r-md">
            <p role="status" className="text-sm text-blue-700">{message}</p>
          </div>
        )}
      </div>

      {/* Action Bar - Organized into sections */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 p-4 bg-grey-50 rounded-lg">
        
        {/* Left: Core Actions */}
        <div className="flex flex-wrap items-center gap-3">
          <Button
            onClick={onRefresh}
            variant="outline"
            className="hover:bg-grey-100 transition-all duration-200"
          >
            <RefreshCw className="h-4 w-4 mr-2" />
            Refresh
          </Button>

          <Button
            onClick={onToggleFastAttendanceMode}
            variant={fastAttendanceMode ? "default" : "outline"}
            className={fastAttendanceMode ? "bg-amber-600 hover:bg-amber-700" : "hover:bg-amber-50 hover:border-amber-300"}
          >
            <Zap className="h-4 w-4 mr-2" />
            {fastAttendanceMode ? 'Fast Mode On' : 'Fast Mode Off'}
          </Button>
        </div>

        {/* Right: Export Actions (Grouped) */}
        <div className="flex items-center gap-3">
          {/* Export dropdown for superadmin */}
          {isSuperAdmin && (onDownloadCsv || onExportToSheets) && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" className="hover:bg-blue-50 hover:border-blue-300">
                  <Download className="h-4 w-4 mr-2" />
                  Export
                  <ChevronDown className="h-4 w-4 ml-2" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                {onDownloadCsv && (
                  <DropdownMenuItem onClick={onDownloadCsv}>
                    <FileSpreadsheet className="h-4 w-4 mr-2" />
                    Download CSV
                  </DropdownMenuItem>
                )}
                {onExportToSheets && (
                  <DropdownMenuItem onClick={onExportToSheets} disabled={isExporting}>
                    {isExporting ? (
                      <>
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        Exporting...
                      </>
                    ) : (
                      <>
                        <FileSpreadsheet className="h-4 w-4 mr-2" />
                        Export to Google Sheets
                      </>
                    )}
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}


        </div>
      </div>


    </div>
  );
};

export default AttendanceHeaderImproved; 
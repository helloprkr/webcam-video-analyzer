/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
*/
/* tslint:disable */
// Copyright 2024 Google LLC

// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at

//     https://www.apache.org/licenses/LICENSE-2.0

// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

import c from 'classnames';
import {useRef, useState} from 'react';
import {generateContent, uploadFile} from './api';
import Chart from './Chart.jsx';
import functions from './functions';
import modes from './modes';
import {timeToSecs} from './utils';
import VideoPlayer from './VideoPlayer.jsx';

const chartModes = Object.keys(modes.Chart.subModes);

export default function App() {
  const [vidUrl, setVidUrl] = useState(null);
  const [file, setFile] = useState(null);
  const [timecodeList, setTimecodeList] = useState(null);
  const [requestedTimecode, setRequestedTimecode] = useState(null);
  const [selectedMode, setSelectedMode] = useState(Object.keys(modes)[0]);
  // FIX: Type activeMode state to be one of the keys of the modes object.
  const [activeMode, setActiveMode] = useState<keyof typeof modes>();
  const [isLoading, setIsLoading] = useState(false);
  const [showSidebar, setShowSidebar] = useState(true);
  const [isLoadingVideo, setIsLoadingVideo] = useState(false);
  const [videoError, setVideoError] = useState(false);
  const [customPrompt, setCustomPrompt] = useState('');
  const [chartMode, setChartMode] = useState(chartModes[0]);
  const [chartPrompt, setChartPrompt] = useState('');
  const [chartLabel, setChartLabel] = useState('');
  // FIX: Provide an initial value for the theme state.
  const [theme] = useState(
    window.matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light',
  );
  const [webcamStream, setWebcamStream] = useState(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const analysisIntervalRef = useRef<NodeJS.Timeout | null>(null);
  // FIX: Type the scrollRef to reference an HTMLElement.
  const scrollRef = useRef<HTMLElement>(null);
  const isCustomMode = selectedMode === 'Custom';
  const isChartMode = selectedMode === 'Chart';
  const isCustomChartMode = isChartMode && chartMode === 'Custom';
  const hasSubMode = isCustomMode || isChartMode;

  const setTimecodes = ({timecodes}) => {
    const newTimecodes = timecodes.map((t) => ({
      ...t,
      text: t.text.replaceAll("\\'", "'"),
    }));
    if (webcamStream) {
      setTimecodeList((prev) => [...newTimecodes, ...(prev || [])].slice(0, 20));
    } else {
      setTimecodeList(newTimecodes);
    }
  };

  const setNumericTimecodes = ({timecodes}) => {
    if (webcamStream) {
      setTimecodeList((prev) => [...timecodes, ...(prev || [])].slice(0, 20));
    } else {
      setTimecodeList(timecodes);
    }
  };

  const getPrompt = (mode) => {
    let prompt;
    if (isCustomMode) {
      prompt = modes[mode].prompt(customPrompt);
    } else if (isChartMode) {
      prompt = modes[mode].prompt(
        isCustomChartMode ? chartPrompt : modes[mode].subModes[chartMode],
      );
    } else {
      prompt = modes[mode].prompt;
    }

    if (webcamStream) {
      return prompt
        .replace(/video/gi, 'image')
        .replace(/scenes/gi, 'image')
        .replace(/scene/gi, 'image')
        .replace(/shots/gi, 'image');
    }
    return prompt;
  };

  const stopAnalysis = () => {
    if (analysisIntervalRef.current) {
      clearInterval(analysisIntervalRef.current);
      analysisIntervalRef.current = null;
    }
    setIsAnalyzing(false);
  };

  const startWebcamAnalysis = async (mode) => {
    stopAnalysis();
    setActiveMode(mode);
    setChartLabel(isChartMode && isCustomChartMode ? chartPrompt : chartMode);
    setIsAnalyzing(true);
    setIsLoading(true);

    // FIX: Type the queried element as HTMLVideoElement to access video-specific properties.
    const videoElement = document.querySelector<HTMLVideoElement>('.videoPlayer video');
    if (!videoElement) {
      setIsAnalyzing(false);
      setIsLoading(false);
      return;
    }

    const canvas = document.createElement('canvas');

    const analyzeFrame = async () => {
      // FIX: Access video-specific properties on the correctly typed element.
      if (videoElement.paused || videoElement.ended || videoElement.readyState < 2) {
        return;
      }

      // FIX: Access video-specific properties on the correctly typed element.
      if (canvas.width !== videoElement.videoWidth) {
        canvas.width = videoElement.videoWidth;
        canvas.height = videoElement.videoHeight;
      }

      const ctx = canvas.getContext('2d');
      // FIX: Use the correctly typed videoElement as a CanvasImageSource.
      ctx.drawImage(videoElement, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg');
      const base64Data = dataUrl.split(',')[1];

      const webcamSystemInstruction = `When given an image and a query, call the relevant function only once with the appropriate timecodes and text for the image`;

      try {
        const resp = await generateContent(
          getPrompt(mode),
          functions({
            set_timecodes: setTimecodes,
            set_timecodes_with_objects: setTimecodes,
            set_timecodes_with_numeric_values: setNumericTimecodes,
          }),
          {inlineData: {mimeType: 'image/jpeg', data: base64Data}},
          webcamSystemInstruction,
        );

        const call = resp.functionCalls?.[0];
        if (call) {
          const now = new Date();
          const timeStr = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}:${now.getSeconds().toString().padStart(2, '0')}`;
          const argsWithTime = {
            // FIX: Cast timecodes to any[] to allow use of map.
            timecodes: (call.args.timecodes as any[]).map((tc) => ({...tc, time: timeStr})),
          };

          ({
            set_timecodes: setTimecodes,
            set_timecodes_with_objects: setTimecodes,
            set_timecodes_with_numeric_values: setNumericTimecodes,
          })[call.name](argsWithTime);
        }
      } catch (e) {
        console.error('Analysis failed', e);
        // Optional: stop analysis on error
      } finally {
        setIsLoading(false);
      }
    };

    await analyzeFrame();
    analysisIntervalRef.current = setInterval(analyzeFrame, 3000);
    // FIX: Add optional chaining because scrollRef.current can be null.
    scrollRef.current?.scrollTo({top: 0});
  };

  const onModeSelect = async (mode) => {
    if (webcamStream) {
      if (isAnalyzing && activeMode === mode) {
        stopAnalysis();
        setActiveMode(null);
      } else {
        startWebcamAnalysis(mode);
      }
      return;
    }

    setActiveMode(mode);
    setIsLoading(true);
    setChartLabel(isChartMode && isCustomChartMode ? chartPrompt : chartMode);

    const resp = await generateContent(
      getPrompt(mode),
      functions({
        set_timecodes: setTimecodes,
        set_timecodes_with_objects: setTimecodes,
        set_timecodes_with_numeric_values: setNumericTimecodes,
      }),
      {file},
    );

    const call = resp.functionCalls?.[0];

    if (call) {
      ({
        set_timecodes: setTimecodes,
        set_timecodes_with_objects: setTimecodes,
        set_timecodes_with_numeric_values: setNumericTimecodes,
      })[call.name](call.args);
    }

    setIsLoading(false);
    // FIX: Add optional chaining because scrollRef.current can be null.
    scrollRef.current?.scrollTo({top: 0});
  };

  const uploadVideo = async (e) => {
    e.preventDefault();
    setIsLoadingVideo(true);
    setVidUrl(URL.createObjectURL(e.dataTransfer.files[0]));

    const file = e.dataTransfer.files[0];

    try {
      const res = await uploadFile(file);
      setFile(res);
      setIsLoadingVideo(false);
    } catch (e) {
      setVideoError(true);
    }
  };

  const startWebcam = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({video: true});
      setWebcamStream(stream);
      setVidUrl('webcam'); // Use a special string to indicate webcam
      setFile(null);
      setTimecodeList(null);
      setActiveMode(null);
    } catch (err) {
      console.error('Error accessing webcam:', err);
      setVideoError(true); // You might want a specific webcam error state
    }
  };

  const stopWebcam = () => {
    if (webcamStream) {
      webcamStream.getTracks().forEach((track) => track.stop());
      setWebcamStream(null);
      setVidUrl(null);
      stopAnalysis();
    }
  };

  const generateButtonText = webcamStream
    ? isAnalyzing
      ? '⏹️ Stop Analysis'
      : '▶️ Start Analysis'
    : '▶️ Generate';

  return (
    <main
      className={theme}
      onDrop={uploadVideo}
      onDragOver={(e) => e.preventDefault()}
      onDragEnter={() => {}}
      onDragLeave={() => {}}>
      <section className="top">
        {vidUrl && !isLoadingVideo && (
          <>
            <div className={c('modeSelector', {hide: !showSidebar})}>
              {hasSubMode ? (
                <>
                  <div>
                    {isCustomMode ? (
                      <>
                        <h2>Custom prompt:</h2>
                        <textarea
                          placeholder="Type a custom prompt..."
                          value={customPrompt}
                          onChange={(e) => setCustomPrompt(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              onModeSelect(selectedMode);
                            }
                          }}
                          // FIX: The rows attribute for a textarea expects a number.
                          rows={5}
                        />
                      </>
                    ) : (
                      <>
                        <h2>Chart this {webcamStream ? 'feed' : 'video'} by:</h2>

                        <div className="modeList">
                          {chartModes.map((mode) => (
                            <button
                              key={mode}
                              className={c('button', {
                                active: mode === chartMode,
                              })}
                              onClick={() => setChartMode(mode)}>
                              {mode}
                            </button>
                          ))}
                        </div>
                        <textarea
                          className={c({active: isCustomChartMode})}
                          placeholder="Or type a custom prompt..."
                          value={chartPrompt}
                          onChange={(e) => setChartPrompt(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              onModeSelect(selectedMode);
                            }
                          }}
                          onFocus={() => setChartMode('Custom')}
                          // FIX: The rows attribute for a textarea expects a number.
                          rows={2}
                        />
                      </>
                    )}
                    <button
                      className="button generateButton"
                      onClick={() => onModeSelect(selectedMode)}
                      disabled={
                        (isCustomMode && !customPrompt.trim()) ||
                        (isChartMode &&
                          isCustomChartMode &&
                          !chartPrompt.trim())
                      }>
                      {generateButtonText}
                    </button>
                  </div>
                  <div className="backButton">
                    <button
                      onClick={() => setSelectedMode(Object.keys(modes)[0])}>
                      <span className="icon">chevron_left</span>
                      Back
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <h2>Explore this {webcamStream ? 'feed' : 'video'} via:</h2>
                    <div className="modeList">
                      {Object.entries(modes).map(([mode, {emoji}]) => (
                        <button
                          key={mode}
                          className={c('button', {
                            active: mode === selectedMode,
                            analyzing: isAnalyzing && activeMode === mode,
                          })}
                          onClick={() => setSelectedMode(mode)}>
                          <span className="emoji">{emoji}</span> {mode}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    {webcamStream && (
                      <button className="button generateButton stop-webcam" onClick={stopWebcam}>
                        🛑 Stop Webcam
                      </button>
                    )}
                    <button
                      className="button generateButton"
                      onClick={() => onModeSelect(selectedMode)}>
                      {generateButtonText}
                    </button>
                  </div>
                </>
              )}
            </div>
            <button
              className="collapseButton"
              onClick={() => setShowSidebar(!showSidebar)}>
              <span className="icon">
                {showSidebar ? 'chevron_left' : 'chevron_right'}
              </span>
            </button>
          </>
        )}

        <VideoPlayer
          url={vidUrl}
          stream={webcamStream}
          requestedTimecode={requestedTimecode}
          timecodeList={timecodeList}
          jumpToTimecode={setRequestedTimecode}
          isLoadingVideo={isLoadingVideo}
          videoError={videoError}
          onStartWebcam={startWebcam}
          isLive={!!webcamStream}
        />
      </section>

      <div className={c('tools', {inactive: !vidUrl})}>
        <section
          className={c('output', {['mode' + activeMode]: activeMode})}
          ref={scrollRef}>
          {isLoading ? (
            <div className="loading">
              Waiting for model<span>...</span>
            </div>
          ) : timecodeList ? (
            activeMode === 'Table' ? (
              <table>
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Description</th>
                    <th>Objects</th>
                  </tr>
                </thead>
                <tbody>
                  {timecodeList.map(({time, text, objects}, i) => (
                    <tr
                      key={i}
                      role={webcamStream ? 'row' : 'button'}
                      onClick={() =>
                        !webcamStream && setRequestedTimecode(timeToSecs(time))
                      }>
                      <td>
                        <time>{time}</time>
                      </td>
                      <td>{text}</td>
                      <td>{objects.join(', ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : activeMode === 'Chart' ? (
              <Chart
                data={timecodeList}
                yLabel={chartLabel}
                jumpToTimecode={
                  webcamStream ? () => {} : setRequestedTimecode
                }
                isLive={!!webcamStream}
              />
            ) : activeMode && modes[activeMode].isList ? (
              <ul>
                {timecodeList.map(({time, text}, i) => (
                  <li key={i} className="outputItem">
                    <button
                      disabled={!!webcamStream}
                      onClick={() =>
                        !webcamStream && setRequestedTimecode(timeToSecs(time))
                      }>
                      <time>{time}</time>
                      <p className="text">{text}</p>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              timecodeList.map(({time, text}, i) => (
                <span
                  key={i}
                  className="sentence"
                  role={webcamStream ? 'text' : 'button'}
                  onClick={() =>
                    !webcamStream && setRequestedTimecode(timeToSecs(time))
                  }>
                  <time>{time}</time>
                  <span>{text}</span>
                </span>
              ))
            )
          ) : null}
        </section>
      </div>
    </main>
  );
}
